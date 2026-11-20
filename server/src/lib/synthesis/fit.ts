/**
 * Task 008 — fitting the synthesis weights: a ridge logistic regression of
 * the outcome on the model terms with the market's log-odds as a fixed
 * offset (a = 0, b = 1), so the penalty λ·Σw² shrinks every weight toward
 * 0, which is the market alone. λ = ∞ returns zero weights without a fit;
 * λ = 0 is solved as 10⁻⁶.
 * `recalibrate` frees a and b (the "recalibrated market" reference row).
 * Rows pass the out-of-sample / vault / evaluation-window guard first; rows
 * without an outcome or a market are left out. Pure.
 */

import { ridgeLogistic } from "../adjust/ridge.ts";
import { MARKET_ONLY } from "./combine.ts";
import { assertWeightFitRows } from "./guard.ts";
import { termsFor, toLogit } from "./terms.ts";
import type { SynthRow, Weights } from "./types.ts";

export interface FitOptions {
  models: readonly string[];
  /** Ridge penalty on the model weights; Infinity means market only. */
  lambda: number;
  /** Seasons the result is judged on; fitting on them throws. */
  evaluation: readonly number[];
  /** Fit a and b too (reference only). */
  recalibrate?: boolean;
}

export const usable = (r: SynthRow): boolean => r.y !== null && r.market !== null;

/** @returns the fitted weights; throws when the regression cannot be solved */
export function fitWeights(rows: readonly SynthRow[], o: FitOptions): Weights {
  assertWeightFitRows(rows, o.evaluation, o.models);
  const zero = Object.fromEntries(o.models.map((m) => [m, 0]));
  if (!o.recalibrate && (o.models.length === 0 || o.lambda === Infinity))
    return o.models.length === 0 ? MARKET_ONLY : { a: 0, b: 1, w: zero };
  const k = o.recalibrate ? 2 : 0;
  // λ = 0 is solved as 10⁻⁶ (numerically zero) so collinear terms stay solvable
  const lambda = o.lambda === Infinity ? 1e12 : Math.max(o.lambda, 1e-6);
  const data = rows.filter(usable).map((r) => {
    const m = r.market as number;
    const t = termsFor(o.models, r.forecasts, m);
    return {
      x: [...(o.recalibrate ? [1, toLogit(m)] : []), ...o.models.map((x) => t[x])],
      y: r.y as 0 | 1,
      ...(o.recalibrate ? {} : { offset: toLogit(m) }),
    };
  });
  const fit = ridgeLogistic(data, { lambda, unpenalized: k ? [0, 1] : [] });
  if (!fit) throw new Error("synthesis weight fit: the regression could not be solved");
  const w = Object.fromEntries(o.models.map((m, i) => [m, fit.beta[k + i]]));
  return o.recalibrate ? { a: fit.beta[0], b: fit.beta[1], w } : { a: 0, b: 1, w };
}
