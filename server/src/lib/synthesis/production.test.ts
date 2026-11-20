/**
 * Task 008 — the production version (no eligible model → market only, no
 * resamples; an eligible model → the chosen method fitted outside the
 * served season), the promotion rule, and the study on synthetic data.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { syntheticRows } from "./fixtures.ts";
import { productionVersion } from "./production.ts";
import { promotion } from "./promotion.ts";
import { runStudy } from "./study.ts";
import type { Scorecard } from "../calibration/scorecard.ts";

const rows = syntheticRows({
  seed: 11,
  seasons: [2016, 2017, 2018, 2019, 2020],
  perSeason: 500,
  useful: ["u"],
  noise: ["n"],
});
const gate = (eligible: string[]) => ({ reportId: "r", decision: "d", eligible, excluded: [] });
const base = {
  rows,
  trainSeasons: [2016, 2017, 2018, 2019],
  served: 2020,
  market: "m",
  seed: 1,
  resamples: 20,
};

describe("productionVersion", () => {
  it("is the market alone when nothing is eligible", () => {
    const v = productionVersion({ ...base, gate: gate([]), method: "shrunk stacking" });
    assert.equal(v.method, "market only");
    assert.deepEqual(v.weights, { a: 0, b: 1, w: {} });
    assert.equal(v.samples.length, 0);
  });

  it("fits the chosen method with resamples when a model is eligible, never on the served season", () => {
    const v = productionVersion({ ...base, gate: gate(["u"]), method: "shrunk stacking" });
    assert.ok(v.weights.w.u > 0);
    assert.ok(v.samples.length > 0);
    assert.throws(() =>
      productionVersion({
        ...base,
        trainSeasons: [2019, 2020],
        gate: gate(["u"]),
        method: "shrunk stacking",
      }),
    );
  });
});

describe("promotion", () => {
  const card = (ci: [number, number]) =>
    ({ slope: { value: 1, ci, fisherCi: ci } }) as unknown as Scorecard;
  const vs = (mean: number, lo: number) => ({
    n: 100,
    logLoss: { mean, lo, hi: mean + 0.01, p: 0.5 },
    brier: null,
  });

  it("recommends only when calibrated and not worse than the market", () => {
    assert.equal(promotion(card([0.8, 1.2]), vs(0, -0.001)).recommend, true);
    assert.equal(promotion(card([1.1, 1.4]), vs(0, -0.001)).recommend, false);
    assert.equal(promotion(card([0.8, 1.2]), vs(0.004, 0.001)).recommend, false);
    assert.equal(promotion(card([0.8, 1.2]), vs(0.003, -0.001)).recommend, false);
  });
});

describe("runStudy", () => {
  it("chooses on the selection folds and flags games only from fold resamples", () => {
    const s = runStudy(rows, ["u", "n"], {
      tests: [2019, 2020],
      selection: [2019],
      seed: 1,
      resamples: 200,
      bootResamples: 30,
    });
    assert.ok(
      ["market only", "equal weights", "shrunk stacking", "unregularized stacking"].includes(
        s.choice.chosen,
      ),
    );
    assert.equal(s.flags.get(2020)?.length, 500);
    assert.equal(s.best.get(2020), "u");
    assert.ok((s.samples.get(2019)?.length ?? 0) > 0);
  });
});
