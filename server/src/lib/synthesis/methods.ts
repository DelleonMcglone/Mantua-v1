/**
 * Task 008 — the combination methods compared, each fitted on training
 * rows only (the guard runs for every one):
 *   market only            w = 0
 *   recalibrated market    a, b fitted, no models (reference row only)
 *   equal weights          w_i = 1/(k+1): the equal-weight log-odds average
 *                          of the market and the k models
 *   unregularized stacking ridge λ = 10⁻⁶ (numerically zero)
 *   shrunk stacking        ridge λ by inner walk-forward cross-validation
 * `SIMPLICITY` is the pre-registered order the method choice prefers.
 */

import { chooseLambda, lambdaLabel, type CvLine } from "./cv.ts";
import { fitWeights } from "./fit.ts";
import { assertWeightFitRows } from "./guard.ts";
import type { MethodName, SynthRow, Weights } from "./types.ts";

export const SIMPLICITY: readonly MethodName[] = [
  "market only",
  "equal weights",
  "shrunk stacking",
  "unregularized stacking",
];

export const UNREGULARIZED_LAMBDA = 1e-6;

export interface FittedMethod {
  method: MethodName;
  weights: Weights;
  lambda: string | null;
  cv: CvLine[] | null;
}

/**
 * @param rows training rows (out-of-sample forecasts, outside the evaluation window)
 * @param models the models admitted to the combination
 * @param evaluation the seasons the result will be judged on
 */
export function fitMethod(
  method: MethodName,
  rows: readonly SynthRow[],
  models: readonly string[],
  evaluation: readonly number[],
): FittedMethod {
  assertWeightFitRows(rows, evaluation, models);
  const base = { evaluation, models };
  switch (method) {
    case "market only":
      return {
        method,
        weights: fitWeights(rows, { ...base, lambda: Infinity }),
        lambda: null,
        cv: null,
      };
    case "recalibrated market":
      return {
        method,
        weights: fitWeights(rows, { ...base, models: [], lambda: 0, recalibrate: true }),
        lambda: null,
        cv: null,
      };
    case "equal weights": {
      const w = Object.fromEntries(models.map((m) => [m, 1 / (models.length + 1)]));
      return { method, weights: { a: 0, b: 1, w }, lambda: null, cv: null };
    }
    case "unregularized stacking":
      return {
        method,
        weights: fitWeights(rows, { ...base, lambda: UNREGULARIZED_LAMBDA }),
        lambda: "0",
        cv: null,
      };
    case "shrunk stacking": {
      const { lambda, table } = chooseLambda(rows, models, evaluation);
      return {
        method,
        weights: fitWeights(rows, { ...base, lambda }),
        lambda: lambdaLabel(lambda),
        cv: table,
      };
    }
  }
}
