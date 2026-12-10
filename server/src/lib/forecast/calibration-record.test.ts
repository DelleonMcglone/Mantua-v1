/**
 * Task 119 — the forecast record: one forecast per game, the model and
 * the baseline scored on the same games, shadow rows left out, and an
 * honest answer when the games are too few.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "./fixture.ts";
import { calibrationRecord, MIN_CALIBRATION_GAMES } from "./calibration-record.ts";
import { games, NOW, kick } from "./calibration-fixture.ts";

void describe("calibrationRecord", () => {
  void it("scores the model and the baseline on the same games, one forecast per game", () => {
    const rows = [
      ...games("a", 40, 26),
      // An earlier view of game a0: the later one stands, the game counts once.
      rec({ id: "a0-early", providerEventId: "a0", agentBps: 9000, createdAt: new Date(0) }),
      // No reference price: left out of both scores, and counted.
      ...games("n", 3, 3, { referenceBookBps: null }),
      // Not settled: counted as pending.
      rec({ id: "p", outcome: null }),
    ];
    const r = calibrationRecord(rows, {}, NOW);
    assert.equal(r.status, "ok");
    assert.equal(r.games, 40);
    assert.deepEqual(r.leftOut, { noReference: 3, pending: 1 });
    assert.equal(r.sufficient, true);
    assert.equal(r.brier.games, 40);
    // 26 of 40 at 0.65: (26·0.35² + 14·0.65²)/40; at 0.60: (26·0.4² + 14·0.6²)/40.
    assert.equal(r.brier.model, 0.2275);
    assert.equal(r.brier.baseline, 0.23);
    const band = r.bins.find((b) => b.fromBps === 6000);
    assert.deepEqual(band, {
      fromBps: 6000,
      toBps: 7000,
      games: 40,
      meanPredictedBps: 6500,
      observedBps: 6500,
      thin: false,
    });
    assert.equal(r.bins.length, 1, "bands with no games are not returned");
    assert.deepEqual(r.period, {
      from: kick(1).toISOString(),
      to: kick(28).toISOString(),
    });
    assert.deepEqual(r.versions, [{ version: "v1", games: 40 }]);
    assert.equal(r.generatedAt, new Date(NOW).toISOString());
  });

  void it("turns an away-side forecast to the home side", () => {
    const rows = games("a", 30, 0, { outcomeIndex: 1, agentBps: 3000, referenceBookBps: 3500 });
    const r = calibrationRecord(rows, {}, NOW);
    // The away side lost every game, so the home side won every one at 70%.
    assert.deepEqual(
      r.bins.map((b) => [b.fromBps, b.meanPredictedBps, b.observedBps]),
      [[7000, 7000, 10_000]],
    );
  });

  void it("leaves shadow and checkpoint rows out entirely", () => {
    const rows = [
      ...games("a", 30, 20),
      ...games("s", 30, 30, { source: "shadow_elo", agentBps: 9500, modelVersion: "elo-x" }),
      ...games("c", 30, 30, { source: "checkpoint", agentBps: 9500 }),
    ];
    const r = calibrationRecord(rows, {}, NOW);
    assert.equal(r.games, 30);
    assert.deepEqual(r.versions, [{ version: "v1", games: 30 }]);
    assert.equal(JSON.stringify(r).includes("elo-x"), false);
  });

  void it("says when the games are too few, and still counts them", () => {
    const r = calibrationRecord(games("a", MIN_CALIBRATION_GAMES - 1, 10), {}, NOW);
    assert.equal(r.sufficient, false);
    assert.equal(r.games, MIN_CALIBRATION_GAMES - 1);
    assert.equal(r.minimumGames, MIN_CALIBRATION_GAMES);
    assert.equal(r.brier.label, "too few to judge");
  });

  void it("an empty ledger is zero games, not an error", () => {
    const r = calibrationRecord([], {}, NOW);
    assert.equal(r.games, 0);
    assert.equal(r.sufficient, false);
    assert.equal(r.period, null);
    assert.deepEqual(r.bins, []);
    assert.deepEqual(r.brier, {
      games: 0,
      model: null,
      baseline: null,
      difference: null,
      label: "too few to judge",
    });
  });

  void it("marks a band with fewer than ten games thin", () => {
    const rows = [...games("a", 30, 20), ...games("b", 4, 4, { agentBps: 8500 })];
    const r = calibrationRecord(rows, {}, NOW);
    assert.equal(r.bins.find((b) => b.fromBps === 8000)?.thin, true);
    assert.equal(r.bins.find((b) => b.fromBps === 6000)?.thin, false);
  });

  void it("filters by league", () => {
    const rows = [...games("a", 30, 20), ...games("b", 5, 5, { league: "nba" })];
    assert.equal(calibrationRecord(rows, {}, NOW).games, 35);
    const nba = calibrationRecord(rows, { league: "nba" }, NOW);
    assert.equal(nba.games, 5);
    assert.deepEqual(nba.scope, { league: "nba" });
    assert.equal(calibrationRecord(rows, { league: "nhl" }, NOW).games, 0);
  });

  void it("keeps a game whose latest view has no reference, on its latest view that has one", () => {
    const rows = [
      ...games("a", 30, 20),
      rec({ id: "late", providerEventId: "a0", referenceBookBps: null, agentBps: 9900 }),
    ];
    rows[0] = { ...rows[0], createdAt: new Date(0) };
    const r = calibrationRecord(rows, {}, NOW);
    assert.equal(r.games, 30);
    assert.equal(r.leftOut.noReference, 0);
    assert.equal(r.bins.length, 1, "the 99% view has no reference and is not scored");
  });

  void it("does not score or await forecasts made after kickoff, or voided games", () => {
    const rows = [
      ...games("a", 30, 20),
      rec({ id: "k", afterKickoff: true, agentBps: 9900 }),
      rec({ id: "k2", afterKickoff: true, outcome: null }),
      rec({ id: "v", voided: true, outcome: null }),
    ];
    const r = calibrationRecord(rows, {}, NOW);
    assert.equal(r.games, 30);
    assert.deepEqual(r.leftOut, { noReference: 0, pending: 0 });
  });

  void it("labels a clear difference and a noisy one", () => {
    // The model at 90% on games the home side always wins; the baseline at 60%.
    const better = calibrationRecord(
      games("a", 40, 40, { agentBps: 9000, referenceBookBps: 6000 }),
      {},
      NOW,
    );
    assert.equal(better.brier.label, "agent better");
    assert.ok((better.brier.difference?.hi ?? 0) < 0);
    const same = calibrationRecord(games("a", 40, 24, { agentBps: 6000 }), {}, NOW);
    assert.equal(same.brier.label, "within the noise");
  });
});
