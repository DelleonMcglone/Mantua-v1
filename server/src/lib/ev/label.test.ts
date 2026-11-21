import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evInterval, evLabel } from "./label.ts";

const pay = { pVoid: 0, voidRefund: null };

void describe("evInterval (Task 014)", () => {
  void it("EV at the payout interval's ends and centre; distance from break-even", () => {
    assert.deepEqual(evInterval({ low: 0.55, central: 0.6, high: 0.66 }, pay, 0.5), {
      low: 0.05,
      central: 0.1,
      high: 0.16,
      breakEven: 0.5,
      lowMinusBreakEven: 0.05,
    });
  });
});

void describe("evLabel (Task 014)", () => {
  const iv = (low: number, high: number) => ({
    low,
    central: (low + high) / 2,
    high,
    breakEven: 0.5,
    lowMinusBreakEven: low,
  });
  void it("positive only when the whole interval is above zero and the evidence flag is true", () => {
    assert.equal(evLabel("signal", iv(0.01, 0.1), true), "positive");
    assert.equal(evLabel("signal", iv(0.01, 0.1), false), "inconclusive");
    assert.equal(evLabel("signal", iv(-0.01, 0.1), true), "inconclusive");
  });
  void it("negative when the whole interval is below zero", () => {
    assert.equal(evLabel("signal", iv(-0.2, -0.01), true), "negative");
  });
  void it("the consensus is never labelled an edge: 'no approved signal'", () => {
    assert.equal(evLabel("consensus", iv(0.05, 0.05), true), "no approved signal");
  });
});
