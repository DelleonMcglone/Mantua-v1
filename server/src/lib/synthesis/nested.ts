/**
 * Task 008 — nested walk-forward. For each outer test season t, every
 * method is fitted on the rows of the seasons before t only (its own inner
 * cross-validation, for shrunk stacking, stays inside those seasons) and
 * then predicts season t unchanged. Rows without a market get no
 * prediction. Pure.
 */

import { synthP } from "./combine.ts";
import { fitMethod, type FittedMethod } from "./methods.ts";
import { termsFor } from "./terms.ts";
import type { MethodName, SynthRow } from "./types.ts";

export interface Fold extends FittedMethod {
  test: number;
  trainSeasons: number[];
  /** game id → synthesized probability for the test season. */
  predictions: Map<string, number>;
}

/**
 * @param rows out-of-sample forecasts of every season
 * @param models the models admitted
 * @param tests outer test seasons
 * @param methods the methods to fit
 */
export function nestedWalkForward(
  rows: readonly SynthRow[],
  models: readonly string[],
  tests: readonly number[],
  methods: readonly MethodName[],
): Fold[] {
  const out: Fold[] = [];
  for (const test of tests) {
    const train = rows.filter((r) => r.season < test);
    const trainSeasons = [...new Set(train.map((r) => r.season))].sort((a, b) => a - b);
    const target = rows.filter((r) => r.season === test && r.market !== null);
    for (const method of methods) {
      const fitted = fitMethod(method, train, models, [test]);
      const predictions = new Map<string, number>();
      for (const r of target) {
        const m = r.market as number;
        predictions.set(r.gameId, synthP(fitted.weights, m, termsFor(models, r.forecasts, m)));
      }
      out.push({ ...fitted, test, trainSeasons, predictions });
    }
  }
  return out;
}
