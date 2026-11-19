/**
 * Task 006 — calibration slope and intercept: a logistic regression of the
 * outcome on the forecast's log-odds, y ~ σ(a + b·logit p), the one
 * implementation every report and test uses. b = 1, a = 0 is calibrated;
 * b < 1 means the forecasts are too extreme (overconfident); b > 1 too
 * compressed (underconfident, the Task 003 pattern); a shifts every
 * forecast toward home (a > 0) or away. Intervals are 95% Wald intervals
 * from the inverse Fisher information (`logisticSe`). The fit itself is
 * the shared ridge Newton solver with no penalty. Pure.
 */

import { predictLogit, ridgeLogistic, solve } from "../adjust/ridge.ts";
import { clipP, type Pair } from "./scores.ts";

const Z = 1.959963984540054;
/** Log-odds of p, clipped at the log-loss ε. */
export const logit = (p: number): number => Math.log(clipP(p) / (1 - clipP(p)));

/** Standard errors from the inverse Fisher information of a logistic fit. */
export function logisticSe(x: readonly number[][], beta: readonly number[]): number[] | null {
  const k = beta.length;
  const h = Array.from({ length: k }, () => Array.from({ length: k }, () => 0));
  for (const row of x) {
    const mu = 1 / (1 + Math.exp(-predictLogit(beta, row)));
    const w = mu * (1 - mu);
    for (let i = 0; i < k; i += 1) for (let j = 0; j < k; j += 1) h[i][j] += w * row[i] * row[j];
  }
  const se: number[] = [];
  for (let j = 0; j < k; j += 1) {
    const col = solve(
      h,
      Array.from({ length: k }, (_, i) => (i === j ? 1 : 0)),
    );
    if (!col || col[j] <= 0) return null;
    se.push(Math.sqrt(col[j]));
  }
  return se;
}

export interface CalibrationFit {
  slope: number;
  intercept: number;
  slopeCi: [number, number];
  interceptCi: [number, number];
  iterations: number;
}

/**
 * Fit y on logit p; null for one-outcome or separable data.
 * @param opts.shrinkTowardOne optional ridge r pulling the intercept to 0
 *   and the slope to 1 (penalty r/2·(a² + (b − 1)²)); keeps small live
 *   samples finite (Task 108's confidence measure uses r = 1e-3). Omitted
 *   or 0: plain maximum likelihood.
 */
export function calibrationFit(
  pairs: readonly Pair[],
  opts: { shrinkTowardOne?: number } = {},
): CalibrationFit | null {
  if (pairs.length < 2) return null;
  const r = opts.shrinkTowardOne ?? 0;
  const x = pairs.map((q) => [1, logit(q.p)]);
  // With shrinkage the slope is fitted as 1 + c, logit p entering as an offset.
  const fit = ridgeLogistic(
    x.map((row, i) => ({ x: row, y: pairs[i].y, offset: r > 0 ? row[1] : 0 })),
    r > 0 ? { lambda: r / 2, unpenalized: [] } : { lambda: 0, unpenalized: [0, 1] },
  );
  if (!fit) return null;
  const intercept = fit.beta[0];
  const slope = r > 0 ? 1 + fit.beta[1] : fit.beta[1];
  if (!Number.isFinite(slope) || Math.abs(slope) > 1e3 || Math.abs(intercept) > 1e3) return null;
  const se = logisticSe(x, [intercept, slope]);
  if (!se) return null;
  return {
    slope,
    intercept,
    slopeCi: [slope - Z * se[1], slope + Z * se[1]],
    interceptCi: [intercept - Z * se[0], intercept + Z * se[0]],
    iterations: fit.iterations,
  };
}
