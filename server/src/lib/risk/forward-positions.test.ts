import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import { position } from "../exposure/exposure-fake.ts";
import {
  HOME_REGULATION_TIE_LOSES,
  HOME_TIE_VOIDS,
  ruleOn,
} from "../scenarios/payout-rule-fake.ts";
import { forwardPositions } from "./forward-positions.ts";

const on = (base: typeof HOME_TIE_VOIDS) => ruleOn("g1", "nfl:BUF", "nfl:MIA", "nfl:BUF", base);
const buf = position({ contractId: "buf", contracts: 100, cost: 50 });
const pHome = new Map([["g1", 0.6]]);

void describe("the forward simulation's open positions pay by their contract's payout (Task 029 fix F4-2)", () => {
  void it("overtime excluded, a regulation tie losing: p = 0.567, not the raw consensus 0.6", () => {
    const [p] = forwardPositions({
      positions: [buf],
      pHome,
      rules: new Map([["buf", on(HOME_REGULATION_TIE_LOSES)]]),
    });
    assert.deepEqual([p.stake, p.contracts], [50, 100]);
    assert.ok(Math.abs(p.p - 0.567) < 1e-4, String(p.p));
  });
  void it("a tie that voids refunds the price: p = (1 − P(void)) × payout + P(void) × price", () => {
    const x = payoutProbability(HOME_TIE_VOIDS.spec, outcomeProbs(0.6, "REG"));
    assert.ok(x.supported);
    const [p] = forwardPositions({
      positions: [buf],
      pHome,
      rules: new Map([["buf", on(HOME_TIE_VOIDS)]]),
    });
    assert.ok(
      Math.abs(p.p - ((1 - x.pVoid) * x.expectedPayout + x.pVoid * 0.5)) < 1e-4,
      String(p.p),
    );
  });
  void it("no spec or no consensus: the price paid (zero edge); pending and empty positions are left out", () => {
    const pending = position({ contractId: "p", pending: true });
    const empty = position({ contractId: "e", contracts: 0, cost: 0 });
    const out = forwardPositions({
      positions: [buf, pending, empty],
      pHome: new Map(),
      rules: new Map(),
    });
    assert.deepEqual(out, [{ stake: 50, contracts: 100, p: 0.5 }]);
  });
});
