import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { consensusPayout } from "../scenarios/position-payout.ts";
import { HOME_REGULATION_TIE_LOSES } from "../scenarios/payout-rule-fake.ts";
import { A1 } from "./attribution-fake.ts";
import { clvOf } from "./clv.ts";

void describe("CLV against the closing consensus uses the held contract's payout (Task 029 fix F4-3)", () => {
  void it("closing consensus P(home) 0.6 on a contract whose regulation tie loses: CLV is 0.567 − entry, not 0.6 − entry", () => {
    // what links-read's closingOf stores as the trade's closing consensus
    const closing = consensusPayout(HOME_REGULATION_TIE_LOSES, "nfl:BUF", 0.6);
    assert.equal(closing, 0.567);
    const entry = A1.entry?.averagePrice ?? 0;
    assert.equal(
      clvOf({ ...A1, closingConsensus: closing }).consensus,
      Math.round((0.567 - entry) * 1e4) / 1e4,
    );
  });
  void it("a spec on the other side, or none: no closing consensus, so no CLV against it", () => {
    assert.equal(consensusPayout(HOME_REGULATION_TIE_LOSES, "nfl:MIA", 0.6), null);
    assert.equal(clvOf({ ...A1, closingConsensus: null }).consensus, null);
  });
});
