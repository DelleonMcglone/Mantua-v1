import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./evaluate.ts";
import { AS_OF, inputs } from "./evaluate-fake.ts";

void describe("evaluate (Task 014 expected value)", () => {
  const r = evaluate(inputs());
  void it("uses the payout probability (0.5997), never the raw win probability (0.6)", () => {
    assert.ok(r.evaluable);
    assert.equal(r.payout.probability, 0.5997);
    assert.equal(r.payout.pVoid, 0);
  });
  void it("prices at the executable fill: 5 contracts at 0.432 → 0.1677 each, 0.8385 total", () => {
    assert.ok(r.evaluable);
    assert.deepEqual([r.price.averagePrice, r.price.worstPrice, r.price.filled], [0.432, 0.45, 5]);
    assert.deepEqual([r.ev.perContract, r.ev.total], [0.1677, 0.8385]);
  });
  void it("gross gap against the price of one contract, separate from EV at size", () => {
    assert.ok(r.evaluable);
    assert.equal(r.grossGap, 0.1797);
  });
  void it("the consensus is labelled 'no approved signal', before costs, with its sources", () => {
    assert.ok(r.evaluable);
    assert.equal(r.label, "no approved signal");
    assert.deepEqual(r.includes, [
      "payout probability under the contract's rules",
      "executable fill price for the requested size",
    ]);
    assert.deepEqual(r.excludes, ["fees and execution costs (before fees and execution costs)"]);
    assert.deepEqual(r.sources, {
      probability: "market consensus",
      probabilityAsOf: AS_OF - 600_000,
      specVersion: 3,
      bookReceivedAt: AS_OF - 30_000,
    });
  });
  void it("the ladder shows EV falling with size, and lockup to the settlement deadline", () => {
    assert.ok(r.evaluable);
    assert.deepEqual(
      r.ladder.map((x) => x.ev?.perContract ?? null),
      [0.1797, 0.1587, 0.1587, 0.1587, 0.1587],
    );
    assert.equal(r.lockup.daysToSettlementDeadline, 1.0833);
  });
});
