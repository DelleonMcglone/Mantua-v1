import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { annualizedEquivalent, capitalLockup, payoffProfile } from "./supplementary.ts";

const r3 = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000);

void describe("supplementary diagnostics (Track C4)", () => {
  void it("annualizes as the spec's example", () => {
    assert.equal(r3(annualizedEquivalent(0.03, 30).value), 0.433);
    assert.equal(r3(annualizedEquivalent(0.03, 300).value), 0.037);
    assert.equal(annualizedEquivalent(0.03, 0).value, null);
    assert.equal(annualizedEquivalent(-1, 30).value, null);
    assert.equal(annualizedEquivalent(0.03, 30).label, "supplementary");
  });

  void it("measures lock-up in dollar-days", () => {
    const l = capitalLockup([
      { stakeUsd: 100, days: 2 },
      { stakeUsd: 50, days: 8 },
      { stakeUsd: 0, days: 30 },
    ]);
    assert.deepEqual(
      { n: l.positions, dd: l.dollarDays, w: l.weightedDays, max: l.longestDays },
      { n: 2, dd: 600, w: 4, max: 8 },
    );
    assert.equal(capitalLockup([]).weightedDays, null);
  });

  void it("shows a 95% win rate making nothing", () => {
    const pnl = [...Array<number>(19).fill(1), -19];
    const p = payoffProfile(pnl);
    assert.equal(p.winRate, 0.95);
    assert.equal(p.expectancy, 0);
    assert.equal(p.breakevenWinRate, 0.95);
    assert.equal(r3(p.payoffRatio), r3(1 / 19));
    assert.ok(p.skewness !== null && p.skewness < -3);
  });
});
