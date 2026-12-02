/**
 * Task 009 — the team-rating grouping added after the hand check: the
 * market's unexplained price is its own rating, an efficiency model's
 * rating substitutes for team strength, and a model with rating inputs but
 * no rating terms on a game is missing that input.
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

describe("team rating grouping", () => {
  it("the market's unexplained price counts as its own team rating: structural", () => {
    const r = classify({
      ...base,
      gap: gap({ "team strength": 0.4 }, { "team strength": 0.4 }, -0.5),
    });
    assert.deepEqual(cats(r), ["structural"]);
    assert.equal(r.dominant?.source, "team rating");
  });

  it("an efficiency model's rating substitutes for team strength: structural, not valuation or missing input", () => {
    const eff = new Set<Factor>(["efficiency", "home field"]);
    const r = classify({
      ...base,
      inputs: eff,
      gap: gap({ efficiency: 0.9 }, { "team strength": 0.2 }),
    });
    assert.deepEqual(cats(r), ["structural"]);
  });

  it("input difference: the model has rating inputs but no rating terms on this game (e.g. week 1)", () => {
    const r = classify({
      ...base,
      gap: gap({ "home field": 0.1 }, { "team strength": 0.6, "home field": 0.1 }),
    });
    assert.deepEqual(cats(r), ["input difference"]);
    assert.equal(r.labels[0].evidence.source, "team rating");
  });

  it("a factor the model has no input for, priced at ≥ 0.15, is a missing input even when not dominant", () => {
    const r = classify({
      ...base,
      gap: gap({ "team strength": 0.9 }, { "team strength": 0.4, "rest and travel": 0.2 }),
    });
    assert.deepEqual(cats(r), ["input difference", "structural"]);
  });

  it("a material gap where no rule fires is labelled unexplained, never left bare", () => {
    const inputs = new Set<Factor>(["team strength", "home field", "other"]);
    const r = classify({
      ...base,
      inputs,
      gap: gap({ "team strength": 0.1 }, { "team strength": 0.1, other: 0.3 }),
    });
    assert.deepEqual(cats(r), ["unexplained"]);
    assert.equal(r.labels[0].evidence.rule, "no rule fired");
  });
});
