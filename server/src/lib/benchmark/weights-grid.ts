/**
 * Task 003 (D-154) — the estimator's weight grid, chosen on training
 * seasons only. Three axes the favourite question points at: the
 * point-differential weight (0 in production since Task 079 left it off
 * pending validation), the season-record gap, and the recent-form gap.
 * `pickWeightsOnSeasons` scores every candidate on the training seasons'
 * games at the decision time and returns the lowest Brier; the test
 * season is never consulted. Pure apart from the forecasters it builds.
 */

import { type BenchGame, type Forecaster, outcomeOf } from "./forecaster.ts";
import { decisionTime, type Decision } from "./harness.ts";
import { brier, type Pair } from "../calibration/scores.ts";
import type { Split } from "./oos.ts";

export const WEIGHT_GRID = {
  marginBpsPerPoint: [0, 100, 200, 300, 400, 500],
  marginCapBps: [1500, 2500],
  formGapBps: [2000, 1000, 0],
} as const;

export type WeightCandidate = Record<string, number>;

/** Every combination, the production defaults first. */
export function candidateWeights(): WeightCandidate[] {
  const out: WeightCandidate[] = [];
  for (const marginBpsPerPoint of WEIGHT_GRID.marginBpsPerPoint)
    for (const marginCapBps of WEIGHT_GRID.marginCapBps)
      for (const formGapBps of WEIGHT_GRID.formGapBps)
        out.push({ marginBpsPerPoint, marginCapBps, formGapBps });
  return out;
}

export interface WeightPick {
  chosen: WeightCandidate;
  trainBrier: number;
  trainGames: number;
  /** Every candidate's training Brier, in grid order. */
  table: { candidate: WeightCandidate; brier: number }[];
}

export async function pickWeightsOnSeasons(
  games: readonly BenchGame[],
  split: Split,
  decision: Decision,
  factory: (candidate: WeightCandidate) => Forecaster,
  candidates: readonly WeightCandidate[] = candidateWeights(),
): Promise<WeightPick> {
  const train = games.filter((g) => split.trainSeasons.includes(g.season) && outcomeOf(g) !== null);
  const table: WeightPick["table"] = [];
  for (const candidate of candidates) {
    const model = factory(candidate);
    const pairs: Pair[] = [];
    for (const g of train) {
      const f = await model.predict(g.gameId, decisionTime(g, decision));
      if (f) pairs.push({ p: f.pHomeWin, y: outcomeOf(g) as 0 | 1 });
    }
    table.push({ candidate, brier: brier(pairs) ?? Number.POSITIVE_INFINITY });
  }
  const best = table.reduce((a, b) => (b.brier < a.brier ? b : a));
  return { chosen: best.candidate, trainBrier: best.brier, trainGames: train.length, table };
}
