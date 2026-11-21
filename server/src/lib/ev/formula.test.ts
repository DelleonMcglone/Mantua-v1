import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evAtFill } from "./formula.ts";

void describe("evAtFill (Task 014 EV formulas, hand-computed)", () => {
  void it("buy YES: EV = payout probability − average fill; total, per dollar, break-even", () => {
    // 0.5997 − 0.42 = 0.1797 per contract; × 5 = 0.8985; ÷ 0.42 = 0.4279 per dollar.
    assert.deepEqual(
      evAtFill(
        { payoutProbability: 0.5997, pVoid: 0, voidRefund: null },
        { averagePrice: 0.42, filledContracts: 5 },
      ),
      {
        perContract: 0.1797,
        total: 0.8985,
        perDollar: 0.4279,
        breakEvenPayoutProbability: 0.42,
      },
    );
  });
  void it("void refunded at cost: EV = (1 − pVoid)·P + pVoid·c − c", () => {
    // 0.98 × 0.6122 + 0.02 × 0.5 − 0.5 = 0.109956
    const r = evAtFill(
      { payoutProbability: 0.6122, pVoid: 0.02, voidRefund: "cost" },
      { averagePrice: 0.5, filledContracts: 1 },
    );
    assert.equal(r.perContract, 0.11);
    assert.equal(r.breakEvenPayoutProbability, 0.5);
  });
  void it("prices at the edges: 99¢ against 0.6 loses 0.39; 1¢ against 0.6 gains 0.59 (59 per dollar)", () => {
    assert.equal(
      evAtFill(
        { payoutProbability: 0.6, pVoid: 0, voidRefund: null },
        { averagePrice: 0.99, filledContracts: 1 },
      ).perContract,
      -0.39,
    );
    assert.equal(
      evAtFill(
        { payoutProbability: 0.6, pVoid: 0, voidRefund: null },
        { averagePrice: 0.01, filledContracts: 1 },
      ).perDollar,
      59,
    );
  });
  void it("a void with no refund rule cannot be priced", () => {
    assert.throws(
      () =>
        evAtFill(
          { payoutProbability: 0.6, pVoid: 0.02, voidRefund: null },
          { averagePrice: 0.5, filledContracts: 1 },
        ),
      /refund/,
    );
  });
});
