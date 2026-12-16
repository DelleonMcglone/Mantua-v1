import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clvSliceReport, probabilityBand, weekCluster } from "./clv-slices.ts";
import type { ScoredRecord } from "./scoring.ts";

const base: ScoredRecord = {
  id: "r",
  sessionId: null,
  marketId: null,
  providerEventId: "e",
  league: "nfl",
  eventStartsAt: new Date("2026-11-01T18:00:00Z"),
  createdAt: new Date("2026-11-01T12:00:00Z"),
  outcomeIndex: 0,
  agentBps: 6000,
  referenceBookBps: 5000,
  referencePoolBps: null,
  closingBps: 5200,
  closingCapturedAfterKickoff: false,
  liquidityUsdc: null,
  confidence: null,
  source: "analyst",
  action: "no_trade",
  modelVersion: "m1",
  afterKickoff: false,
  checkpoint: null,
  outcome: 1,
  voided: false,
};
const rec = (o: Partial<ScoredRecord>): ScoredRecord => ({ ...base, ...o });

void describe("CLV slices (Track C1)", () => {
  void it("bands and weeks", () => {
    assert.equal(probabilityBand(5000), "40–60%");
    assert.equal(probabilityBand(10_000), "75–100%");
    assert.equal(probabilityBand(0), "0–25%");
    // Sunday 2026-11-01 belongs to the week starting Monday 2026-10-26
    assert.equal(weekCluster("nfl", new Date("2026-11-01T18:00:00Z")), "nfl|2026-10-26");
    assert.equal(weekCluster(null, new Date("2026-11-02T01:00:00Z")), "unknown|2026-11-02");
  });

  void it("slices every dimension and counts missing quotes per cell", () => {
    const records = [
      rec({ id: "a" }),
      rec({
        id: "b",
        eventStartsAt: new Date("2026-11-08T18:00:00Z"),
        createdAt: new Date("2026-11-08T17:00:00Z"),
        closingBps: 4900,
      }),
      rec({ id: "c", league: "nba", referenceBookBps: null }),
      rec({ id: "d", closingBps: null }),
      rec({ id: "e", agentBps: 5000 }),
      rec({ id: "f", outcome: null }),
    ];
    const r = clvSliceReport(records);
    assert.equal(r.all.n, 2);
    assert.deepEqual(r.all.missing, { noReference: 1, noClosing: 1, noSelection: 1 });
    assert.equal(r.all.meanClvBps, 50);
    assert.equal(r.all.weeks, 2);
    assert.ok(r.all.ci && r.all.ci.lo <= 50 && r.all.ci.hi >= 50);
    const nba = r.by.league.find((c) => c.key === "nba");
    assert.deepEqual(nba && { n: nba.n, ref: nba.missing.noReference }, { n: 0, ref: 1 });
    assert.deepEqual(
      r.by.horizon.map((c) => c.key),
      ["<2h", "2-24h"],
    );
    assert.equal(r.by.model.length, 1);
    assert.equal(r.by.probability.find((c) => c.key === "40–60%")?.n, 2);
  });

  void it("gives no interval with one week", () => {
    const r = clvSliceReport([rec({ id: "a" }), rec({ id: "b" })]);
    assert.equal(r.all.weeks, 1);
    assert.equal(r.all.ci, null);
  });
});
