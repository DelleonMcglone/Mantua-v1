/**
 * Task 008 — the combination formula and the per-model terms: anchored on
 * the market in log-odds; specialists contribute their own adjustment only
 * where they speak; missing forecasts drop out; extremes are clipped.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contributions, MARKET_ONLY, synthLogit, synthP } from "./combine.ts";
import { P_CLIP, termOf, termsFor, toLogit } from "./terms.ts";

const close = (a: number, b: number, eps = 1e-9): void => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} vs ${String(b)}`);
};

describe("terms", () => {
  it("an independent model's term is its log-odds gap to the market", () => {
    const t = termOf("efficiency", { p: 0.7 }, 0.6);
    close(t.value ?? NaN, toLogit(0.7) - toLogit(0.6));
  });

  it("a speaking specialist's term is its own adjustment, not its gap to the market", () => {
    const t = termOf("qb", { p: 0.8, adjustment: 0.12, silent: false }, 0.6);
    close(t.value ?? NaN, 0.12);
  });

  it("a silent specialist's term is exactly 0, with a note", () => {
    const t = termOf("rest", { p: 0.55, adjustment: 0, silent: true }, 0.6);
    assert.equal(t.value, 0);
    assert.match(t.note ?? "", /nothing to say/);
  });

  it("a missing forecast has no term (null) and drops out of the sum", () => {
    assert.equal(termOf("efficiency", undefined, 0.6).value, null);
    const terms = termsFor(
      ["efficiency", "qb"],
      { qb: { p: 0.6, adjustment: 0.1, silent: false } },
      0.6,
    );
    assert.deepEqual(terms, { efficiency: 0, qb: 0.1 });
  });

  it("clips probabilities near 0 and 1 before log-odds", () => {
    close(toLogit(0), toLogit(P_CLIP));
    close(toLogit(1), toLogit(1 - P_CLIP));
    assert.ok(Number.isFinite(termOf("efficiency", { p: 1 }, 0).value ?? NaN));
  });
});

describe("synthLogit", () => {
  it("market only returns the market exactly", () => {
    close(synthP(MARKET_ONLY, 0.63, {}), 0.63);
  });

  it("computes a + b · logit market + Σ w · t", () => {
    const w = { a: 0.1, b: 0.9, w: { m1: 0.5, m2: -0.2 } };
    const got = synthLogit(w, 0.6, { m1: 0.4, m2: 1 });
    close(got, 0.1 + 0.9 * toLogit(0.6) + 0.5 * 0.4 - 0.2 * 1);
  });

  it("reports each model's contribution in log-odds", () => {
    const c = contributions({ a: 0, b: 1, w: { m1: 0.5 } }, { m1: 0.4 });
    assert.deepEqual(c, { m1: 0.2 });
  });
});
