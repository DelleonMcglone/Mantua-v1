import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  blendBps,
  blendLogOdds,
  calibrationVersion,
  candidateGrid,
  clipProb,
  logit,
  MIN_TEST_PAIRS,
  scoreBlend,
  type BlendPair,
} from "./calibration-blend.ts";

const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;

void describe("log-odds shrinkage (Task 082)", () => {
  void it("w = 0 reproduces the market and w = 1 the independent model", () => {
    assert.ok(near(blendLogOdds(0.5117, 0.6164, 0), 0.6164));
    assert.ok(near(blendLogOdds(0.5117, 0.6164, 1), 0.5117));
  });

  void it("w = 0.3 lands where the hand calculation says", () => {
    // logit(0.6164) = 0.47423…, logit(0.5117) = 0.04681…; blend = 0.47423 + 0.3·(0.04681 − 0.47423) = 0.34600… → 0.58564…
    const li = logit(0.5117);
    const lm = logit(0.6164);
    const expected = 1 / (1 + Math.exp(-(lm + 0.3 * (li - lm))));
    assert.ok(near(blendLogOdds(0.5117, 0.6164, 0.3), expected));
    assert.ok(Math.abs(expected - 0.5856) < 0.001);
  });

  void it("clips to epsilon so a 0 or 1 input never produces an infinite logit", () => {
    assert.equal(clipProb(0), 1e-4);
    assert.equal(clipProb(1), 1 - 1e-4);
    assert.ok(Number.isFinite(blendLogOdds(0, 1, 0.5)));
  });

  void it("blendBps rounds and is null without a market line", () => {
    assert.equal(blendBps(5117, 6164, 0), 6164);
    assert.equal(blendBps(5117, 6164, 1), 5117);
    assert.equal(blendBps(5117, 6164, 0.3), 5857);
    assert.equal(blendBps(5117, null, 0.3), null);
    assert.equal(calibrationVersion(0.3), "logit-shrinkage-w0.3");
  });

  void it("scoreBlend: Brier and log loss on a known pair", () => {
    const s = scoreBlend([{ at: 0, pIndependent: 0.7, pMarket: 0.7, y: 1 }], 0.5);
    assert.ok(near(s.brier ?? 0, 0.09));
    assert.ok(near(s.logLoss ?? 0, -Math.log(0.7)));
  });
});

void describe("candidateGrid", () => {
  // Market is right on every game; the independent model is wrong-ish. 40 pairs.
  const pairs: BlendPair[] = Array.from({ length: 40 }, (_, i) => ({
    at: i,
    pIndependent: i % 2 ? 0.45 : 0.55,
    pMarket: i % 2 ? 0.8 : 0.2,
    y: i % 2 ? 1 : 0,
  }));

  void it("splits chronologically and scores every weight on both halves", () => {
    const g = candidateGrid(pairs, 0.5);
    assert.equal(g.nTrain, 20);
    assert.equal(g.nTest, 20);
    assert.equal(g.splitAt, 20);
    assert.deepEqual(
      g.rows.map((r) => r.w),
      [0, 0.1, 0.2, 0.3, 0.5, 1],
    );
    // Market-only is best here; the independent-only is worst.
    const b = (w: number) => g.rows.find((r) => r.w === w)?.test.brier ?? 1;
    assert.ok(b(0) < b(0.3) && b(0.3) < b(1));
  });

  void it("recommends the market when the test half is too small", () => {
    const g = candidateGrid(pairs, 0.5);
    assert.equal(g.recommendedW, 0);
    assert.match(g.recommendationNote, new RegExp(`fewer than ${String(MIN_TEST_PAIRS)}`));
  });

  void it("recommends a weight only when it beats the market held out on enough pairs", () => {
    // Independent is right, market is flat: the best weight should be 1.
    const good: BlendPair[] = Array.from({ length: 80 }, (_, i) => ({
      at: i,
      pIndependent: i % 2 ? 0.8 : 0.2,
      pMarket: 0.5,
      y: i % 2 ? 1 : 0,
    }));
    const g = candidateGrid(good, 0.5);
    assert.equal(g.nTest, 40);
    assert.equal(g.recommendedW, 1);
    assert.match(g.recommendationNote, /held-out Brier/);
    const flat = candidateGrid(pairs.concat(pairs), 0.5);
    assert.equal(flat.recommendedW, 0);
    assert.match(flat.recommendationNote, /no candidate beat the market/);
  });
});
