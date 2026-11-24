import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import {
  AWAY_REGULATION_TIE_LOSES,
  HOME,
  HOME_REGULATION_TIE_LOSES,
  HOME_TIE_VOIDS,
} from "./payout-rule-fake.ts";
import { consensusPayout, meanPayout, payoutRegions } from "./position-payout.ts";
import { slatePnl } from "./slate-pnl.ts";
import { slateRisk } from "./slate-risk.ts";

const pay = (r: typeof HOME, pHome: number) => {
  const x = payoutProbability(r.spec, outcomeProbs(pHome, r.seasonType));
  assert.ok(x.supported);
  return x;
};
const pos = (paysOnHome: boolean, price: number, rule: typeof HOME | null) => ({
  gameId: "g1",
  paysOnHome,
  contracts: 100,
  price,
  notRefunded: 0.01,
  rule,
});
const g1 = [{ gameId: "g1", pHome: 0.6 }];

void describe("payout regions: Task 013's payout probability for the held contract (Task 029 fix F4)", () => {
  void it("overtime excluded and a regulation tie loses: the contract is worth 0.567 where the raw P(home) is 0.6", () => {
    const r = payoutRegions(HOME_REGULATION_TIE_LOSES, 0.6, 0.5, true);
    assert.equal(r.basis, "payout");
    assert.ok(
      Math.abs(meanPayout(r, 0.5) - pay(HOME_REGULATION_TIE_LOSES, 0.6).expectedPayout) < 1e-4,
    );
    assert.ok(0.6 - meanPayout(r, 0.5) > 0.03);
  });
  void it("no spec, no probability, or a spec on the other side: valued at its price, with the reason", () => {
    assert.deepEqual(
      [
        payoutRegions(null, 0.6, 0.45, true).reason,
        payoutRegions(HOME, null, 0.45, true).reason,
        payoutRegions(HOME, 0.6, 0.45, false).reason,
        meanPayout(payoutRegions(null, 0.6, 0.45, true), 0.45),
      ],
      [
        "no contract spec in force",
        "no probability for the game",
        "the spec's outcome is the other side",
        0.45,
      ],
    );
  });
  void it("a consensus as the held contract's payout probability; null on the other side's team or without a spec", () => {
    assert.deepEqual(
      [
        consensusPayout(HOME_REGULATION_TIE_LOSES, "nfl:BUF", 0.6),
        consensusPayout(HOME_REGULATION_TIE_LOSES, "nfl:MIA", 0.6),
        consensusPayout(null, "nfl:BUF", 0.6),
        consensusPayout(HOME, "nfl:BUF", null),
      ],
      [0.567, null, null, null],
    );
  });
});

void describe("slate P&L settles each position by its own contract's payout (Task 029 fix F4-1)", () => {
  void it("a regulation-tie-loses contract: expected P&L 100 × (0.567 − 0.5) = 6.7, not the raw 10, enumerated and simulated", () => {
    const one = [pos(true, 0.5, HOME_REGULATION_TIE_LOSES)];
    const e = slatePnl(one, g1);
    assert.deepEqual([e.method, e.expectedPnl, e.probabilityOfLoss], ["enumerated", 6.7, 0.433]);
    const s = slateRisk(one, g1);
    assert.ok(Math.abs(s.expectedPnl - 6.7) < 1.5, String(s.expectedPnl));
  });
  void it("both sides of one game, each losing a regulation tie: the 5.5% tie loses both, where the raw P(home) had one side always paying", () => {
    const both = [
      pos(true, 0.5, HOME_REGULATION_TIE_LOSES),
      pos(false, 0.4, AWAY_REGULATION_TIE_LOSES),
    ];
    const r = slatePnl(both, g1);
    // either team wins: +50 − 40 or −50 + 60 = +10; a regulation tie: −50 − 40 = −90
    assert.deepEqual([r.outcomes, r.worstCase, r.best, r.probabilityOfLoss], [3, -90, 10, 0.055]);
    assert.ok(Math.abs(slateRisk(both, g1).probabilityOfLoss - 0.055) < 0.01);
  });
  void it("a tie that voids: the void outcome keeps only what is not refunded", () => {
    const r = slatePnl([pos(true, 0.5, HOME_TIE_VOIDS)], g1);
    const p = pay(HOME_TIE_VOIDS, 0.6);
    // +50 on a BUF win, −1 (0.01 × 100 not refunded) on a tie, −50 on a MIA win
    assert.equal(r.outcomes, 3);
    assert.ok(Math.abs(r.expectedPnl - (p.pFull * 50 - p.pVoid - p.pZero * 50)) < 0.01);
    assert.ok(Math.abs(r.probabilityOfLoss - (p.pVoid + p.pZero)) < 1e-4);
  });
  void it("a position with no spec is valued at its price and listed", () => {
    const r = slatePnl([pos(true, 0.5, null)], g1);
    assert.deepEqual(
      [r.expectedPnl, r.valuedAtPrice],
      [0, [{ gameId: "g1", reason: "no contract spec in force" }]],
    );
  });
});
