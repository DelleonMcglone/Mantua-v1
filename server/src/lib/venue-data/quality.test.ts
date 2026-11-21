import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bookFlags, jumpsWithoutTrades, pairSumFlag } from "./quality.ts";

const top = (bestBid: number | null, bestAsk: number | null, receivedAt = 0) => ({
  bestBid,
  bestAsk,
  receivedAt,
});

void describe("bookFlags (Task 012 data quality)", () => {
  void it("a healthy book has no flags", () => {
    assert.deepEqual(bookFlags(top(0.4, 0.42)), []);
  });
  void it("crossed, empty, one-sided and extreme-spread books are flagged", () => {
    assert.deepEqual(bookFlags(top(0.43, 0.42)), ["crossed_book"]);
    assert.deepEqual(bookFlags(top(null, null)), ["empty_book"]);
    assert.deepEqual(bookFlags(top(0.4, null)), ["one_sided_book"]);
    assert.deepEqual(bookFlags(top(0.2, 0.31)), ["extreme_spread"]);
  });
  void it("a price outside [0, 1] is flagged out_of_range", () => {
    assert.deepEqual(bookFlags(top(-0.1, 0.42)), ["out_of_range"]);
  });
});

void describe("jumpsWithoutTrades", () => {
  void it("a mid move of more than 5 points with no trade between is flagged; with a trade it is not", () => {
    const tops = [top(0.4, 0.42, 1000), top(0.5, 0.52, 2000), top(0.6, 0.62, 3000)];
    assert.deepEqual(jumpsWithoutTrades(tops, [2500]), [{ at: 2000, from: 0.41, to: 0.51 }]);
  });
  void it("one-sided tops have no mid and are skipped", () => {
    assert.deepEqual(jumpsWithoutTrades([top(0.4, null, 1), top(0.9, 0.92, 2)], []), []);
  });
});

void describe("pairSumFlag", () => {
  void it("YES + NO mids far from 1 are flagged; within 3 points they are not", () => {
    assert.equal(pairSumFlag(0.41, 0.6), null);
    assert.deepEqual(pairSumFlag(0.41, 0.65), { sum: 1.06, flag: "pair_sum_off" });
    assert.equal(pairSumFlag(null, 0.6), null);
  });
});
