/**
 * Task 008 — choosing the shrinkage strength by walk-forward
 * cross-validation inside the training seasons. For each training season s
 * after the first, the weights are fitted on the seasons before s and
 * scored on s; λ is the grid value with the lowest mean log loss over all
 * those games, ties to the larger λ (closer to the market). With one
 * training season there is no inner fold and λ = ∞ (market only). Pure.
 */

import { lossLog } from "../calibration/scores.ts";
import { synthP } from "./combine.ts";
import { fitWeights, usable } from "./fit.ts";
import { termsFor } from "./terms.ts";
import type { SynthRow } from "./types.ts";

export const LAMBDA_GRID: readonly number[] = [0, 3, 10, 30, 100, 300, 1000, 3000, 10000, Infinity];

export const lambdaLabel = (l: number): string => (l === Infinity ? "∞" : String(l));

export interface CvLine {
  lambda: string;
  /** Mean validation log loss; null when a fit failed. */
  logLoss: number | null;
  n: number;
}

/**
 * @param rows training rows only (out-of-sample forecasts)
 * @param models the eligible models
 * @param evaluation the outer test seasons (guarded against)
 * @returns the chosen λ and the validation table
 */
export function chooseLambda(
  rows: readonly SynthRow[],
  models: readonly string[],
  evaluation: readonly number[],
  grid: readonly number[] = LAMBDA_GRID,
): { lambda: number; table: CvLine[] } {
  const seasons = [...new Set(rows.map((r) => r.season))].sort((a, b) => a - b);
  if (seasons.length < 2 || models.length === 0) return { lambda: Infinity, table: [] };
  const table: CvLine[] = [];
  let best = { lambda: Infinity, loss: Infinity };
  for (const lambda of grid) {
    let sum = 0;
    let n = 0;
    let failed = false;
    for (const s of seasons.slice(1)) {
      try {
        const w = fitWeights(
          rows.filter((r) => r.season < s),
          { models, lambda, evaluation: [...evaluation, s] },
        );
        for (const r of rows.filter((x) => x.season === s && usable(x))) {
          const m = r.market as number;
          sum += lossLog(synthP(w, m, termsFor(models, r.forecasts, m)), r.y as 0 | 1);
          n += 1;
        }
      } catch {
        failed = true;
      }
    }
    const loss = failed || n === 0 ? null : sum / n;
    table.push({ lambda: lambdaLabel(lambda), logLoss: loss, n });
    if (
      loss !== null &&
      loss <= best.loss + 1e-12 &&
      (loss < best.loss - 1e-12 || lambda > best.lambda)
    )
      best = { lambda, loss };
  }
  return { lambda: best.lambda, table };
}
