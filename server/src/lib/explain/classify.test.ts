/**
 * Task 009 — each classification rule on synthetic cases built to trigger
 * it, the materiality threshold and overlapping labels.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decomposeGap } from "./attribution.ts";
import { classify } from "./classify.ts";
import type { Factor } from "./vocabulary.ts";

const gap = (
  model: Partial<Record<Factor, number>>,
  market: Partial<Record<Factor, number>>,
  extra = 0,
) => {
  const mt = Object.entries(model).map(([factor, value]) => ({
    factor: factor as Factor,
    source: factor,
    value,
  }));
  const kt = Object.entries(market).map(([factor, value]) => ({
    factor: factor as Factor,
    source: factor,
    value,
  }));
  const ml = mt.reduce((s, t) => s + t.value, 0);
  const kl = kt.reduce((s, t) => s + t.value, 0) + extra;
  return decomposeGap({ model: "m", logit: ml, terms: mt }, { logit: kl, terms: kt });
};
const base = {
  inputs: new Set<Factor>(["team strength", "QB availability", "home field"]),
  move: null,
  unconfirmed: [],
};
const cats = (r: ReturnType<typeof classify>) => r.labels.map((l) => l.category).sort();

describe("classify", () => {
  it("below 0.20 log-odds is not material and gets no label", () => {
    const r = classify({ ...base, gap: gap({ "team strength": 0.5 }, { "team strength": 0.4 }) });
    assert.equal(r.material, false);
    assert.deepEqual(r.labels, []);
  });

  it("structural: team strength dominates", () => {
    const r = classify({
      ...base,
      gap: gap(
        { "team strength": 1.0, "home field": 0.1 },
        { "team strength": 0.4, "home field": 0.1 },
      ),
    });
    assert.deepEqual(cats(r), ["structural"]);
    assert.equal(r.dominant?.source, "team strength");
  });

  it("valuation: a non-strength factor both sides see, weighed differently", () => {
    const r = classify({
      ...base,
      gap: gap(
        { "team strength": 0.4, "QB availability": -0.6 },
        { "team strength": 0.4, "QB availability": -0.2 },
      ),
    });
    assert.deepEqual(cats(r), ["valuation difference"]);
  });

  it("input difference (missing input): the market prices a factor the model has no input for", () => {
    const r = classify({
      ...base,
      gap: gap({ "team strength": 0.4 }, { "team strength": 0.4, "injuries (non-QB)": -0.4 }),
    });
    assert.deepEqual(cats(r), ["input difference"]);
    assert.match(r.labels[0].evidence.rule as string, /missing input/);
  });

  it("input difference (unconfirmed input) at kickoff − 24 h", () => {
    const r = classify({
      ...base,
      unconfirmed: [{ factor: "QB availability", note: "home starter listed Questionable" }],
      gap: gap(
        { "team strength": 0.4, "QB availability": -0.5 },
        { "team strength": 0.4, "QB availability": -0.1 },
      ),
    });
    assert.deepEqual(cats(r), ["input difference", "valuation difference"]);
  });

  it("unexplained: the market's unexplained price dominates, or nothing reaches 40%", () => {
    const r = classify({
      ...base,
      gap: gap({ "team strength": 0.4 }, { "team strength": 0.4 }, -0.5),
    });
    assert.deepEqual(cats(r), ["unexplained"]);
    const flat = classify({
      ...base,
      inputs: new Set<Factor>([
        "team strength",
        "QB availability",
        "home field",
        "rest and travel",
      ]),
      gap: gap(
        {
          "team strength": 0.3,
          "QB availability": 0.25,
          "home field": 0.2,
          "rest and travel": 0.2,
        },
        {},
      ),
    });
    assert.deepEqual(cats(flat), ["unexplained"]);
  });

  it("information timing: the market moved away from the model after its forecast", () => {
    const g = gap({ "team strength": 0.9 }, { "team strength": 0.4 });
    const move = {
      fromLogit: 0.55,
      toLogit: 0.4,
      net: -0.15,
      maxUp: 0.02,
      maxDown: -0.17,
      fromMs: 0,
      toMs: 1,
      points: 3,
    };
    assert.deepEqual(cats(classify({ ...base, gap: g, move })), [
      "information timing",
      "structural",
    ]);
    const toward = { ...move, net: 0.15, toLogit: 0.7 };
    assert.deepEqual(cats(classify({ ...base, gap: g, move: toward })), ["structural"]);
  });
});
