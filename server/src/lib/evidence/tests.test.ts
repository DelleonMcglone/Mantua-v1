import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import { encompassing } from "./encompassing.ts";
import { combinationGain, fitCombination, pairedVsMarket } from "./combination.ts";
import { clvTest } from "./clv.ts";
import { benjaminiHochberg } from "./fdr.ts";

const sig = (z: number) => 1 / (1 + Math.exp(-z));
/** Games where the outcome depends on the market's log-odds and, with weight `w`, on a model signal the market lacks. */
function synth(n: number, w: number, seed: number) {
  const rnd = seededRandom(seed);
  return Array.from({ length: n }, (_, i) => {
    const m = (rnd() - 0.5) * 3;
    const s = (rnd() - 0.5) * 3;
    const y: 0 | 1 = rnd() < sig(m + w * s) ? 1 : 0;
    return {
      gameId: `g${String(i)}`,
      season: 2016 + (i % 8),
      y,
      market: sig(m),
      model: sig(m + s),
    };
  });
}

void describe("encompassing regression (Task 007)", () => {
  void it("recovers a known model weight with a Fisher interval and a one-sided p-value", () => {
    const r = encompassing(synth(6000, 0.5, 1));
    assert.ok(r);
    assert.ok(Math.abs(r.modelCoef - 0.5) < 0.08, String(r.modelCoef));
    assert.ok(r.ci[0] > 0 && r.p < 0.001);
    assert.equal(r.n, 6000);
  });
  void it("a model that adds nothing gets a coefficient near 0 and no significance", () => {
    const r = encompassing(synth(6000, 0, 2));
    assert.ok(r && r.ci[0] < 0 && r.ci[1] > 0 && r.p > 0.05, JSON.stringify(r));
  });
});

void describe("combination gain and paired losses", () => {
  void it("fitting a combination on vault seasons is refused", () => {
    assert.throws(
      () => fitCombination(synth(50, 0, 1).map((r) => ({ ...r, season: 2007 }))),
      /vault/,
    );
  });
  void it("a combination fitted on earlier games lowers log loss on later games when the model has information", () => {
    const fit = fitCombination(synth(4000, 0.6, 3));
    assert.ok(fit);
    const g = combinationGain(synth(3000, 0.6, 4), fit, { seed: 7, resamples: 300 });
    assert.ok(
      g.logLoss.mean < 0 && g.logLoss.ci[1] < 0 && g.logLoss.p < 0.01,
      JSON.stringify(g.logLoss),
    );
    const none = combinationGain(synth(3000, 0, 5), fitCombination(synth(4000, 0, 6)) ?? fit, {
      seed: 7,
      resamples: 300,
    });
    assert.ok(none.logLoss.p > 0.05, JSON.stringify(none.logLoss));
  });
  void it("paired model-vs-market losses: a noisy model is significantly worse than the market (two-sided)", () => {
    const p = pairedVsMarket(synth(3000, 0, 8), { seed: 7, resamples: 300 });
    assert.ok(p.logLoss.mean > 0 && p.logLoss.p < 0.01, JSON.stringify(p.logLoss));
    assert.equal(p.n, 3000);
  });
});

void describe("closing line value", () => {
  const rnd = seededRandom(9);
  const rows = (k: number) =>
    Array.from({ length: 500 }, () => {
      const dec = (rnd() - 0.5) * 2;
      const d = (rnd() - 0.5) * 0.6;
      const move = k * d + (rnd() - 0.5) * 0.2;
      return { pModel: sig(dec + d), pDecision: sig(dec), pClose: sig(dec + move) };
    });
  void it("when the line moves toward the model, the slope of move on disagreement is positive and significant", () => {
    const r = clvTest(rows(0.3));
    assert.ok(r && Math.abs(r.slope - 0.3) < 0.05 && r.p < 0.001, JSON.stringify(r));
    assert.ok((r.towardShare ?? 0) > 0.6);
  });
  void it("when the line ignores the model, no significance", () => {
    const r = clvTest(rows(0));
    assert.ok(r && r.p > 0.05, JSON.stringify(r));
  });
});

void describe("Benjamini–Hochberg", () => {
  void it("hand-checked adjusted values, in the input order, monotone and capped at 1", () => {
    assert.deepEqual(benjaminiHochberg([0.01, 0.04, 0.03, 0.005]), [0.02, 0.04, 0.04, 0.02]);
    assert.deepEqual(benjaminiHochberg([0.9, 0.95]), [0.95, 0.95]);
    assert.deepEqual(benjaminiHochberg([]), []);
  });
});
