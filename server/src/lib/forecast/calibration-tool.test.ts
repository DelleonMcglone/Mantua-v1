/**
 * Task 119 — the calibration summary behind `mantua_forecast_calibration`:
 * matched scoring, short bins marked, evaluation rows out, and an honest
 * "insufficient data".
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { calibrationSummary, forecastCalibrationTool } from "./calibration-tool.ts";
import { rec } from "./fixture.ts";

const NOW = Date.parse("2026-12-10T05:00:00Z");
const at = (iso: string) => new Date(iso);

void describe("calibrationSummary", () => {
  void it("scores Mantua and the reference on the same forecasts only", () => {
    const s = calibrationSummary(
      [
        // Mantua 80% vs reference 60%, won: 0.04 vs 0.16.
        rec({ id: "a", agentBps: 8000, referenceBookBps: 6000, outcome: 1 }),
        // Mantua 70% vs reference 50%, lost: 0.49 vs 0.25.
        rec({ id: "b", agentBps: 7000, referenceBookBps: 5000, outcome: 0 }),
        // No reference price: in the bins, never in the pair.
        rec({ id: "c", agentBps: 9000, referenceBookBps: null, outcome: 1 }),
      ],
      NOW,
    );
    assert.equal(s.status, "ok");
    assert.deepEqual(s.sample, {
      games: 3,
      matched: 2,
      pending: 0,
      minPerBand: 30,
      minToCompare: 100,
    });
    assert.ok(s.scores);
    const { n, mantuaBrier, referenceBrier, label } = s.scores;
    assert.deepEqual([n, mantuaBrier, referenceBrier], [2, 0.265, 0.205]);
    // Two games: no direction, whatever the two scores are.
    assert.equal(label, "too few to judge");
    assert.equal(
      s.bins.reduce((n, b) => n + b.count, 0),
      3,
    );
  });

  void it("marks every bin short of the minimum and gives each its range", () => {
    const many = Array.from({ length: 30 }, (_, n) =>
      rec({
        id: `f${String(n)}`,
        sessionId: `s${String(n)}`,
        agentBps: 6500,
        outcome: n % 3 === 0 ? 0 : 1,
      }),
    );
    const s = calibrationSummary([...many, rec({ id: "x", agentBps: 2500, outcome: 0 })], NOW);
    const band = (fromBps: number) => s.bins.find((b) => b.fromBps === fromBps);
    assert.deepEqual(
      [band(6000)?.count, band(6000)?.enough, band(6000)?.toBps, band(6000)?.hitRateBps],
      [30, true, 7000, 6667],
    );
    assert.deepEqual([band(2000)?.count, band(2000)?.enough], [1, false]);
    assert.deepEqual([band(9000)?.count, band(9000)?.meanPredictedBps], [0, null]);
  });

  void it("keeps shadow and checkpoint rows, open and late forecasts out", () => {
    const s = calibrationSummary(
      [
        rec({ id: "a", outcome: 1 }),
        rec({ id: "shadow", source: "shadow_elo", agentBps: 1000, outcome: 1 }),
        rec({ id: "chk", source: "checkpoint", agentBps: 1000, outcome: 1 }),
        rec({ id: "late", afterKickoff: true, outcome: 1 }),
        rec({ id: "open", outcome: null }),
      ],
      NOW,
    );
    assert.ok(s.sample);
    assert.equal(s.sample.games, 1);
    assert.equal(s.sample.pending, 1);
    assert.deepEqual(s.modelVersions, [{ version: "v1", games: 1 }]);
  });

  void it("states the period of the settled forecasts and filters by model version", () => {
    const records = [
      rec({ id: "a", eventStartsAt: at("2026-11-01T18:00:00Z"), modelVersion: "v1" }),
      rec({ id: "b", eventStartsAt: at("2026-12-06T18:00:00Z"), modelVersion: "v2" }),
    ];
    const all = calibrationSummary(records, NOW);
    assert.deepEqual(all.period, {
      from: "2026-11-01T18:00:00.000Z",
      to: "2026-12-06T18:00:00.000Z",
    });
    assert.deepEqual(all.modelVersions, [
      { version: "v1", games: 1 },
      { version: "v2", games: 1 },
    ]);
    const v2 = calibrationSummary(records, NOW, { modelVersion: "v2" });
    assert.equal(v2.sample?.games, 1);
    assert.equal(v2.modelVersion, "v2");
  });

  void it("answers insufficient_data with nothing settled, never zeros", () => {
    const s = calibrationSummary([rec({ id: "open", outcome: null })], NOW);
    assert.equal(s.status, "insufficient_data");
    assert.equal(s.scores, null);
    assert.deepEqual(s.bins, []);
    assert.match(s.note, /no settled forecasts/i);
  });

  void it("tells a version with no record from a league with no record", () => {
    // The chart shows a registry version ("1"); the ledger's are hashes.
    const s = calibrationSummary([rec({ id: "a" })], NOW, { modelVersion: "1" });
    assert.equal(s.status, "unknown_version");
    assert.match(s.note, /not the version number an analysis shows/);
    assert.equal(s.scores, null);
  });

  void it("is one league's record: another league's games are not counted", () => {
    const s = calibrationSummary([rec({ id: "a" }), rec({ id: "b", league: "nba" })], NOW);
    assert.equal(s.league, "nfl");
    assert.equal(s.sample?.games, 1);
  });
});

void describe("forecastCalibrationTool", () => {
  void it("reads the ledger once and validates its input", async () => {
    let reads = 0;
    const deps = {
      read: () => {
        reads += 1;
        return Promise.resolve([rec({ id: "a" })]);
      },
    };
    const out = await forecastCalibrationTool(deps, {}, NOW);
    assert.equal(out["status"], "ok");
    assert.equal(reads, 1);
    await assert.rejects(forecastCalibrationTool(deps, { shadow: true }, NOW), /invalid input/);
    await assert.rejects(forecastCalibrationTool(deps, { league: "nba" }, NOW), /invalid input/);
    // A null version is no version, and "all" is a version like any other.
    assert.equal(
      (await forecastCalibrationTool(deps, { modelVersion: null }, NOW))["status"],
      "ok",
    );
    const all = await forecastCalibrationTool(deps, { modelVersion: "all" }, NOW);
    assert.equal(all["status"], "unknown_version");
  });
});
