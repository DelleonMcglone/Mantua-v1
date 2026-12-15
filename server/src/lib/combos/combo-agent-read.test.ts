import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { consensusBpsFor } from "./combo-agent-read.ts";

void describe("the consensus a combo leg's edge is measured against (D-183)", () => {
  void it("reads the NFL's home probability for both sides, and no Draw", () => {
    assert.equal(consensusBpsFor(0, 6_200, undefined), 6_200);
    assert.equal(consensusBpsFor(1, 6_200, undefined), 3_800);
    assert.equal(consensusBpsFor(2, 6_200, undefined), null);
  });

  void it("reads another league's stored line, the Draw its own number", () => {
    const line = { homeBps: 4_700, drawBps: 2_900 };
    assert.equal(consensusBpsFor(0, undefined, line), 4_700);
    assert.equal(consensusBpsFor(2, undefined, line), 2_900);
    assert.equal(consensusBpsFor(1, undefined, line), 2_400);
    const twoWay = { homeBps: 6_200, drawBps: null };
    assert.equal(consensusBpsFor(1, undefined, twoWay), 3_800);
    assert.equal(consensusBpsFor(2, undefined, twoWay), null);
  });

  void it("has none for a game with no line", () => {
    assert.equal(consensusBpsFor(0, undefined, undefined), null);
  });
});
