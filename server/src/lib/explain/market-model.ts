/**
 * Task 009 — the market-implied factor model. The market shows a price,
 * not terms, so its log-odds is regressed (ridge, linear, intercept free)
 * on the shared Task 004 inputs, on earlier seasons only; each column's
 * fitted β·x is the market's implied price for that input. Fitting refuses
 * vault seasons; pricing refuses a season the model was fitted on. Pure.
 */

import { solve } from "../adjust/ridge.ts";
import { assertTrainable } from "../vault/seasons.ts";
import type { MarketTerms } from "./attribution.ts";
import { factorOf, type Factor } from "./vocabulary.ts";

/**
 * The shared inputs. The intercept is the market's home edge (factor "home
 * field") and `neutralHome` its correction at neutral sites, so the home
 * edge is not split between an intercept and a near-constant home column.
 */
export const MARKET_COLUMNS: readonly string[] = [
  "eloLogit",
  "neutralHome",
  "international",
  "homePost2020",
  "qbAdj",
  "injOL",
  "injSKILL",
  "injDL",
  "injLB",
  "injDB",
  "olCluster",
  "restDiff",
  "byeDiff",
  "shortDiff",
  "awayKm1000",
  "tzShift",
  "earlyWest",
];

export interface MarketFit {
  intercept: number;
  beta: Record<string, number>;
  seasons: number[];
}

export interface MarketRow {
  season: number;
  x: Readonly<Record<string, number>>;
  marketLogit: number;
}

/** @param lambda ridge penalty on every column but the intercept */
export function fitMarketModel(
  rows: readonly MarketRow[],
  seasons: readonly number[],
  lambda = 1,
): MarketFit {
  assertTrainable(seasons, "market-implied factor model");
  const use = rows.filter((r) => seasons.includes(r.season));
  const k = MARKET_COLUMNS.length + 1;
  const a = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (__, j) => (i === j && i > 0 ? lambda : 0)),
  );
  const b = Array.from({ length: k }, () => 0);
  for (const r of use) {
    const x = [1, ...MARKET_COLUMNS.map((c) => r.x[c] ?? 0)];
    for (let i = 0; i < k; i += 1) {
      b[i] += x[i] * r.marketLogit;
      for (let j = 0; j < k; j += 1) a[i][j] += x[i] * x[j];
    }
  }
  const beta = solve(a, b);
  if (!beta) throw new Error("market-implied factor model: singular system");
  return {
    intercept: beta[0],
    beta: Object.fromEntries(MARKET_COLUMNS.map((c, i) => [c, beta[i + 1]])),
    seasons: [...seasons],
  };
}

/**
 * @param marketLogit the market's actual log-odds for the game
 * @param season the game's season (must not be one the model was fitted on)
 */
export function marketTerms(
  fit: MarketFit,
  x: Readonly<Record<string, number>>,
  marketLogit: number,
  season?: number,
): MarketTerms {
  if (season !== undefined && fit.seasons.includes(season))
    throw new Error(`market-implied factor model was fitted on ${String(season)}`);
  const terms = [
    {
      factor: "home field" as Factor,
      source: "market intercept (home edge)",
      value: fit.intercept,
    },
  ];
  for (const c of MARKET_COLUMNS)
    terms.push({ factor: factorOf(c), source: c, value: fit.beta[c] * (x[c] ?? 0) });
  return { logit: marketLogit, terms };
}
