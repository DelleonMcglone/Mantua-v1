/**
 * Task 008 — the weight fit: only out-of-sample, non-vault rows outside the
 * evaluation window; shrinkage gives noise models ~0 weight and a useful
 * model positive weight; strongly correlated models stay stable.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseLambda } from "./cv.ts";
import { fitWeights } from "./fit.ts";
import { syntheticRows } from "./fixtures.ts";

const SEASONS = [2016, 2017, 2018, 2019];

describe("fitWeights guards", () => {
  const rows = syntheticRows({ seed: 1, seasons: SEASONS, perSeason: 50, useful: ["m"] });

  it("refuses an in-sample prediction (fitted on its own season)", () => {
    const bad = rows.map((r, i) => (i === 3 ? { ...r, trainedThrough: r.season } : r));
    assert.throws(
      () => fitWeights(bad, { models: ["m"], lambda: 10, evaluation: [2025] }),
      /in-sample/,
    );
  });

  it("refuses a model whose own forecast was selected on the row's season", () => {
    const bad = rows.map((r) =>
      r.season === 2018
        ? { ...r, forecasts: { m: { p: r.forecasts.m?.p ?? 0.5, trainedThrough: 2022 } } }
        : r,
    );
    assert.throws(
      () => fitWeights(bad, { models: ["m"], lambda: 10, evaluation: [2025] }),
      /in-sample/,
    );
  });

  it("refuses vault seasons", () => {
    const vault = syntheticRows({ seed: 2, seasons: [2007], perSeason: 20, useful: ["m"] });
    assert.throws(
      () => fitWeights([...rows, ...vault], { models: ["m"], lambda: 10, evaluation: [2025] }),
      /vault/,
    );
  });

  it("refuses the evaluation window", () => {
    assert.throws(
      () => fitWeights(rows, { models: ["m"], lambda: 10, evaluation: [2019] }),
      /evaluation window/,
    );
  });

  it("λ = ∞ or no models returns the market exactly", () => {
    assert.deepEqual(fitWeights(rows, { models: ["m"], lambda: Infinity, evaluation: [2025] }).w, {
      m: 0,
    });
    assert.deepEqual(fitWeights(rows, { models: [], lambda: 10, evaluation: [2025] }), {
      a: 0,
      b: 1,
      w: {},
    });
  });
});

describe("shrinkage on synthetic data", () => {
  it("noise models get ~0 weight under the cross-validated penalty", () => {
    const rows = syntheticRows({
      seed: 3,
      seasons: SEASONS,
      perSeason: 600,
      noise: ["n1", "n2", "n3"],
    });
    const models = ["n1", "n2", "n3"];
    const { lambda } = chooseLambda(rows, models, [2025]);
    const w = fitWeights(rows, { models, lambda, evaluation: [2025] }).w;
    for (const m of models)
      assert.ok(Math.abs(w[m]) < 0.05, `${m}: ${String(w[m])} (λ ${String(lambda)})`);
  });

  it("a known-useful model gets clearly positive weight; noise beside it stays near 0", () => {
    const rows = syntheticRows({
      seed: 4,
      seasons: SEASONS,
      // 16,000 games: the noise weight's standard error is ≈ 0.035, so 0.1 is ≈ 3 SE
      perSeason: 4000,
      useful: ["good"],
      noise: ["bad"],
      hidden: 0.6,
      modelNoise: 0.4,
    });
    const { lambda } = chooseLambda(rows, ["good", "bad"], [2025]);
    const w = fitWeights(rows, { models: ["good", "bad"], lambda, evaluation: [2025] }).w;
    assert.ok(w.good > 0.3, `good ${String(w.good)}`);
    assert.ok(Math.abs(w.bad) < 0.1, `bad ${String(w.bad)}`);
  });

  it("two near-identical useful models share the weight stably under shrinkage", () => {
    const rows = syntheticRows({
      seed: 5,
      seasons: SEASONS,
      perSeason: 600,
      useful: ["a"],
      twins: { b: "a" },
      hidden: 0.6,
      modelNoise: 0.4,
    });
    const w = fitWeights(rows, { models: ["a", "b"], lambda: 300, evaluation: [2025] }).w;
    assert.ok(w.a > 0 && w.b > 0, JSON.stringify(w));
    assert.ok(Math.abs(w.a - w.b) < 0.1, JSON.stringify(w));
  });

  it("with a single training season there is no inner fold, so λ = ∞", () => {
    const rows = syntheticRows({ seed: 6, seasons: [2018], perSeason: 200, useful: ["m"] });
    assert.equal(chooseLambda(rows, ["m"], [2025]).lambda, Infinity);
  });
});
