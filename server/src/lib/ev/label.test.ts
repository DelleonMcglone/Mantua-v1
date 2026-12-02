import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evLabel } from "./label.ts";

void describe("evLabel (Task 014)", () => {
  const iv = (low: number, high: number) => ({ low, high });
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
