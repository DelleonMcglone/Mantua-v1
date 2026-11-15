import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { joinWithConsensus, type JoinRow } from "./join.ts";

const H = 3_600_000;
const K = Date.parse("2025-09-07T17:00:00Z");
const row = (hoursBefore: number, homeProb: number): JoinRow => ({
  asOfMs: K - hoursBefore * H,
  kickoffMs: K,
  homeProb,
});
const rows = new Map<string, JoinRow[]>([
  ["g1", [row(24, 0.6), row(1, 0.65), row(0.1, 0.7), row(-1, 0.95)]],
  ["g2", [row(24, 0.4), row(0.5, 0.45)]],
  ["g3", []],
]);
const f = (id: string, bps: number, outcome: 0 | 1 | null) => ({
  id,
  startsAt: K,
  homeProbabilityBps: bps,
  outcome,
});

void describe("joinWithConsensus (Task 001)", () => {
  const r = joinWithConsensus(
    [f("g1", 7000, 1), f("g2", 5000, 0), f("g3", 6000, 1), f("g1", 7000, null)],
    rows,
  );
  void it("pairs forecasts that have an outcome and a consensus at T−1 h; the rest are counted", () => {
    assert.equal(r.paired, 2);
    assert.equal(r.unpaired, 2);
  });
  void it("market side is the consensus available one hour before kickoff, never the in-play row", () => {
    // g1 at T−1h → 0.65 (exactly on the boundary is available); g2 → 0.4 (the 0.5 h row is later)
    const expected = ((0.65 - 1) ** 2 + (0.4 - 0) ** 2) / 2;
    assert.ok(Math.abs((r.market.brier ?? 0) - expected) < 1e-9);
    const model = ((0.7 - 1) ** 2 + (0.5 - 0) ** 2) / 2;
    assert.ok(Math.abs((r.model.brier ?? 0) - model) < 1e-9);
  });
  void it("closing side uses the last pre-kickoff row", () => {
    const expected = ((0.7 - 1) ** 2 + (0.45 - 0) ** 2) / 2;
    assert.ok(Math.abs((r.closing.brier ?? 0) - expected) < 1e-9);
  });
  void it("paired Brier difference (model − market) with a normal 95% interval, mean gap and agreement", () => {
    assert.ok(r.pairedBrierDiff);
    const d1 = (0.7 - 1) ** 2 - (0.65 - 1) ** 2;
    const d2 = (0.5 - 0) ** 2 - (0.4 - 0) ** 2;
    assert.ok(Math.abs(r.pairedBrierDiff.mean - (d1 + d2) / 2) < 1e-9);
    assert.ok(
      r.pairedBrierDiff.ci95[0] < r.pairedBrierDiff.mean &&
        r.pairedBrierDiff.mean < r.pairedBrierDiff.ci95[1],
    );
    assert.ok(Math.abs((r.meanAbsGap ?? 0) - (0.05 + 0.1) / 2) < 1e-9);
    assert.equal(r.sameFavourite, 1); // g1 both home; g2 model is 0.5 (no favourite)
  });
  void it("nothing paired → null statistics", () => {
    const e = joinWithConsensus([f("g3", 6000, 1)], rows);
    assert.equal(e.paired, 0);
    assert.equal(e.model.brier, null);
    assert.equal(e.pairedBrierDiff, null);
  });
});
