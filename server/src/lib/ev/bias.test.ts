import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BACKTEST_CONFIG, biasReport, bucketOf, type BacktestEntry } from "./bias.ts";

const e = (predicted: number, realized: number, label = "no approved signal"): BacktestEntry => ({
  contractId: "c",
  gameId: "g",
  decision: "kickoff − 1 h",
  predicted,
  realized,
  label,
});

void describe("biasReport (Task 014 EV bias backtest)", () => {
  void it("no entries: says so, with no ratio and no CI", () => {
    const r = biasReport([], BACKTEST_CONFIG);
    assert.deepEqual(
      [r.overall.n, r.overall.ratio, r.overall.ratioCi, r.note],
      [0, null, null, "no settled contract with a stored book at a decision time yet"],
    );
    assert.equal(r.basis, "before fees and execution costs");
    assert.equal(
      biasReport([], BACKTEST_CONFIG, "after fees and execution costs").basis,
      "after fees and execution costs",
    );
    assert.equal(
      biasReport([e(0.08, -0.5, "positive"), e(0.01, 0.1)], BACKTEST_CONFIG).positive,
      1,
    );
  });
  void it("realized ÷ predicted as a ratio of sums, and the mean difference, hand-computed", () => {
    const r = biasReport([e(0.1, 0.2), e(0.1, -0.1), e(0.2, 0.3)], BACKTEST_CONFIG);
    // sums: predicted 0.4, realized 0.4 → ratio 1; differences 0.1, −0.2, 0.1 → mean 0
    assert.deepEqual([r.overall.n, r.overall.ratio, r.overall.meanDiff], [3, 1, 0]);
    assert.ok(r.overall.ratioCi && r.overall.ratioCi.lo <= 1 && r.overall.ratioCi.hi >= 1);
  });
  void it("the bootstrap is seeded: the same entries give the same CI", () => {
    const xs = [e(0.1, 0.2), e(0.1, -0.1), e(0.2, 0.3), e(0.05, 0)];
    assert.deepEqual(
      biasReport(xs, BACKTEST_CONFIG).overall.meanDiffCi,
      biasReport(xs, BACKTEST_CONFIG).overall.meanDiffCi,
    );
  });
  void it("by EV bucket and by label", () => {
    const r = biasReport([e(-0.1, -0.2), e(0.02, 0.1), e(0.08, -0.5, "positive")], BACKTEST_CONFIG);
    assert.deepEqual(
      r.byBucket.map((b) => [b.bucket, b.n]),
      [
        ["< −0.05", 1],
        ["0 to 0.05", 1],
        ["≥ 0.05", 1],
      ],
    );
    assert.deepEqual(
      r.byLabel.map((b) => [b.label, b.n]),
      [
        ["no approved signal", 2],
        ["positive", 1],
      ],
    );
    assert.equal(bucketOf(-0.05), "−0.05 to 0");
  });
});
