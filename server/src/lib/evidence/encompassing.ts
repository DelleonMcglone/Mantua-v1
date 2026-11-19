/**
 * Task 007 — the encompassing test: does a model carry information the
 * market does not? A logistic regression of the outcome on the market's
 * log-odds and the model's log-odds,
 *   y ~ σ(a + b_market · logit p_market + b_model · logit p_model),
 * fitted by maximum likelihood (the shared Newton solver, no penalty).
 * Information beyond the market means b_model > 0: the market does not
 * encompass the model. Reported with its Fisher standard error, a 95% Wald
 * interval and a one-sided p-value (H1: b_model > 0). Pure.
 */

import { predictLogit, ridgeLogistic } from "../adjust/ridge.ts";
import { logisticSe, logit } from "../calibration/logistic.ts";
import { normalCdf } from "../calibration/spiegelhalter.ts";

export interface MarketRow {
  gameId: string;
  season: number;
  y: 0 | 1;
  /** Market home-win probability. */
  market: number;
  /** Model home-win probability. */
  model: number;
}

export interface Encompassing {
  n: number;
  intercept: number;
  marketCoef: number;
  modelCoef: number;
  se: number;
  ci: [number, number];
  z: number;
  /** One-sided, H1: modelCoef > 0. */
  p: number;
}

export const designRow = (r: Pick<MarketRow, "market" | "model">): number[] => [
  1,
  logit(r.market),
  logit(r.model),
];

/** @returns the fit and the model coefficient's test; null when the regression cannot be fitted */
export function encompassing(rows: readonly MarketRow[]): Encompassing | null {
  if (rows.length < 3) return null;
  const x = rows.map(designRow);
  const fit = ridgeLogistic(
    x.map((row, i) => ({ x: row, y: rows[i].y })),
    { lambda: 0, unpenalized: [0, 1, 2] },
  );
  if (!fit || fit.beta.some((b) => !Number.isFinite(b) || Math.abs(b) > 1e3)) return null;
  const se = logisticSe(x, fit.beta);
  if (!se) return null;
  const [intercept, marketCoef, modelCoef] = fit.beta;
  const z = modelCoef / se[2];
  return {
    n: rows.length,
    intercept,
    marketCoef,
    modelCoef,
    se: se[2],
    ci: [modelCoef - 1.959963984540054 * se[2], modelCoef + 1.959963984540054 * se[2]],
    z,
    p: 1 - normalCdf(z),
  };
}

/** The probability a fitted [a, b_market, b_model] (or [a, b_market]) gives a game. */
export const combinedP = (
  beta: readonly number[],
  r: Pick<MarketRow, "market" | "model">,
): number => 1 / (1 + Math.exp(-predictLogit(beta, designRow(r).slice(0, beta.length))));
