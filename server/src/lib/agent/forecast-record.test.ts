import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "../forecast/fixture.ts";
import { FORECAST_RECORD_VERSION, forecastTrackRecord } from "./forecast-record.ts";

const kick = new Date("2026-11-01T18:00:00Z");

/** The owner's rows: three settled page views, one pending, one logged after kickoff, one evaluation row. */
const records = [
  rec({
    id: "a",
    source: "page",
    agentBps: 6200,
    referenceBookBps: 6500,
    outcome: 1,
    eventStartsAt: kick,
  }),
  rec({
    id: "b",
    source: "page",
    agentBps: 4500,
    referenceBookBps: 4000,
    outcome: 0,
    eventStartsAt: kick,
    modelVersion: "v2",
  }),
  rec({
    id: "c",
    source: "analyst",
    agentBps: 5500,
    referenceBookBps: null,
    referencePoolBps: null,
    outcome: 1,
    eventStartsAt: kick,
  }),
  rec({
    id: "d",
    source: "research",
    outcome: null,
    eventStartsAt: new Date("2026-11-08T18:00:00Z"),
  }),
  rec({ id: "e", source: "scan", afterKickoff: true, outcome: 0, eventStartsAt: kick }),
  rec({ id: "f", source: "shadow_elo", checkpoint: "t1", outcome: 1, eventStartsAt: kick }),
];

void describe("forecast track record — the owner's forecasts, separate from trading (Task 107, roadmap P2.3)", () => {
  const r = forecastTrackRecord(records);

  void it("is versioned and counts the sample without the evaluation rows", () => {
    assert.equal(r.version, FORECAST_RECORD_VERSION);
    assert.deepEqual(r.sample, {
      records: 5,
      views: 5,
      scoreable: 3,
      pending: 1,
      afterKickoff: 1,
      voided: 0,
      firstAt: "2026-10-24T17:00:00.000Z",
      latestAt: "2026-10-24T17:00:00.000Z",
    });
  });

  void it("scores the agent on settled pregame views and the reference on the views that had one", () => {
    assert.equal(r.quality.n, 3);
    // a: (0.62−1)² = 0.1444; b: 0.45² = 0.2025; c: (0.55−1)² = 0.2025 → mean 0.18313
    assert.ok(Math.abs((r.quality.brier ?? 0) - 0.183133) < 1e-5);
    assert.equal(r.reference.n, 2, "c carried no reference");
    // a: (0.65−1)² = 0.1225; b: 0.40² = 0.16 → mean 0.14125
    assert.ok(Math.abs((r.reference.brier ?? 0) - 0.14125) < 1e-9);
    // paired on a and b: agent (0.1444+0.2025)/2 = 0.17345 − reference 0.14125 = +0.0322
    assert.ok(Math.abs((r.reference.pairedBrierDiff ?? 0) - 0.0322) < 1e-9);
    assert.ok(
      (r.reference.minDetectableDiff ?? 0) > 0.1,
      "two games: the noise floor dwarfs the gap",
    );
    assert.ok(
      r.quality.bins.every((b) => b.count > 0),
      "only occupied bins are reported",
    );
  });

  void it("outcomes count every settled view, losses included", () => {
    assert.deepEqual(r.outcomes, { won: 2, lost: 1, pending: 1, voided: 0 });
  });

  void it("provenance names model versions, sources and actions with counts", () => {
    assert.deepEqual(r.provenance.modelVersions, [
      { modelVersion: "v1", views: 4 },
      { modelVersion: "v2", views: 1 },
    ]);
    assert.deepEqual(
      r.provenance.sources.map((s) => s.source),
      ["analyst", "page", "research", "scan"],
    );
    assert.deepEqual(r.provenance.actions, [{ action: "no_trade", rows: 5 }]);
  });

  void it("says what the numbers cannot show", () => {
    const text = r.limitations.join("\n");
    assert.ok(text.includes("fewer than 120"));
    assert.ok(text.includes("nobody could trade at"));
    assert.ok(text.includes("1 row logged at or after kickoff"));
    assert.ok(text.includes("Nothing is filtered by outcome"));
  });

  void it("an empty ledger is a zero record, not an error", () => {
    const empty = forecastTrackRecord([]);
    assert.equal(empty.sample.records, 0);
    assert.equal(empty.quality.brier, null);
    assert.equal(empty.reference.pairedBrierDiff, null);
    assert.deepEqual(empty.outcomes, { won: 0, lost: 0, pending: 0, voided: 0 });
    assert.ok(empty.limitations.some((l) => l.includes("No forecasts")));
  });
});
