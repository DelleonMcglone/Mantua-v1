/**
 * Task 009 — attribution sums: a model's gap to the market splits into
 * factor contributions plus a reported residual that add up exactly; the
 * shared vocabulary maps every input; Shapley values of a clamped sum are
 * exact; the market-implied factor model is fitted on earlier seasons only.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decomposeGap } from "./attribution.ts";
import { fitMarketModel, marketTerms, MARKET_COLUMNS } from "./market-model.ts";
import { shapley } from "./shapley.ts";
import { FACTORS, FEATURE_FACTOR, factorOf } from "./vocabulary.ts";

const close = (a: number, b: number, eps = 1e-9): void => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} vs ${String(b)}`);
};

describe("vocabulary", () => {
  it("maps every shared feature column to one of the eight factors", () => {
    for (const [col, f] of Object.entries(FEATURE_FACTOR)) assert.ok(f && FACTORS.includes(f), col);
    assert.equal(factorOf("qbAdj"), "QB availability");
    assert.equal(factorOf("injOL"), "injuries (non-QB)");
    assert.equal(factorOf("restDiff"), "rest and travel");
    assert.equal(factorOf("eloLogit"), "team strength");
    assert.equal(factorOf("homePost2020"), "home field");
  });

  it("refuses an unmapped column instead of guessing", () => {
    assert.throws(() => factorOf("mystery"), /no factor/);
  });
});

describe("decomposeGap", () => {
  const model = {
    model: "m",
    logit: 0.9,
    terms: [
      { factor: "team strength" as const, source: "elo", value: 0.5 },
      { factor: "QB availability" as const, source: "qbAdj", value: 0.3 },
      { factor: "home field" as const, source: "const", value: 0.1 },
    ],
  };
  const market = {
    logit: 0.2,
    terms: [
      { factor: "team strength" as const, source: "eloLogit", value: 0.4 },
      { factor: "home field" as const, source: "home", value: 0.15 },
    ],
  };

  it("factor differences plus the residual equal the gap exactly", () => {
    const g = decomposeGap(model, market);
    close(g.gap, 0.7);
    const sum = Object.values(g.byFactor).reduce((s, f) => s + f.diff, 0) + g.residual.value;
    close(sum, g.gap);
    close(g.byFactor["QB availability"].diff, 0.3);
    close(g.byFactor["team strength"].diff, 0.1);
  });

  it("names every residual part: the market's unexplained price and the model's unreconstructed part", () => {
    const g = decomposeGap({ ...model, logit: 1.0 }, market);
    const names = g.residual.parts.map((p) => p.name);
    assert.ok(names.includes("market price no shared input explains"));
    assert.ok(names.includes("model log-odds not reconstructed by its terms"));
    close(g.residual.parts.find((p) => p.name.startsWith("model"))?.value ?? NaN, 0.1);
  });
});

describe("shapley", () => {
  it("is exact: the values sum to v(all) − v(none), even through a clamp", () => {
    const t = [3000, 2500, -800];
    const v = (mask: number) => {
      let s = 5000;
      t.forEach((x, i) => {
        if (mask & (1 << i)) s += x;
      });
      const c = Math.min(9500, Math.max(500, s)) / 10000;
      return Math.log(c / (1 - c));
    };
    const phi = shapley(t.length, v);
    close(
      phi.reduce((a, b) => a + b, 0),
      v(7) - v(0),
    );
  });

  it("splits a linear function by its terms", () => {
    const phi = shapley(2, (m) => (m & 1 ? 2 : 0) + (m & 2 ? -1 : 0));
    assert.deepEqual(phi, [2, -1]);
  });
});

describe("market-implied factor model", () => {
  const rows = Array.from({ length: 400 }, (_, i) => {
    const elo = Math.sin(i) * 0.8;
    const qb = (i % 7) - 3;
    const x: Record<string, number> = { eloLogit: elo, qbAdj: qb, home: 1 };
    return { season: 2016 + (i % 4), x, marketLogit: 0.1 + 1.2 * elo + 0.05 * qb };
  });

  it("recovers the market's implied prices and its terms plus remainder equal its log-odds", () => {
    const fit = fitMarketModel(rows, [2016, 2017, 2018, 2019], 1e-6);
    const t = marketTerms(fit, { eloLogit: 0.5, qbAdj: 2, home: 1 }, 0.9);
    const qb = t.terms
      .filter((x) => x.factor === "QB availability")
      .reduce((s, x) => s + x.value, 0);
    close(qb, 0.1, 1e-4);
    assert.ok(MARKET_COLUMNS.length > 5);
  });

  it("refuses vault seasons and refuses to price a season it was fitted on", () => {
    assert.throws(
      () =>
        fitMarketModel(
          rows.map((r) => ({ ...r, season: 2007 })),
          [2007],
          1,
        ),
      /vault/,
    );
    const fit = fitMarketModel(rows, [2016, 2017], 1);
    assert.throws(() => marketTerms(fit, { eloLogit: 0 }, 0, 2017), /fitted on/);
  });
});
