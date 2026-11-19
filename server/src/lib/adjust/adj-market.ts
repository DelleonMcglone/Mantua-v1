/**
 * Task 004 — one version against the market on the held-out season,
 * through the Task 002 harness at the same decision time: the harness
 * evaluation, the favourite-band bias with intervals, the slope interval,
 * and the paired difference from the previous version on the games both
 * scored. Pure apart from the forecasters' calls.
 */

import { bucketBias, slopeCi, type BandBias } from "../benchmark/bias.ts";
import type { BenchGame, Forecaster } from "../benchmark/forecaster.ts";
import type { ScoredGame } from "../benchmark/harness.ts";
import { declareSplit } from "../benchmark/oos.ts";
import { evaluateModel, type ModelEvaluation } from "../benchmark/run.ts";
import type { MeanCi } from "../benchmark/significance.ts";
import { pairedDelta, type PairedDelta, type Pooled } from "./adj-eval.ts";

export interface MarketLine {
  name: string;
  evaluation: ModelEvaluation;
  bias: BandBias[];
  slope: MeanCi | null;
  vsPrevious: PairedDelta | null;
}

const asPooled = (games: readonly ScoredGame[]): Pooled[] =>
  games.map((g) => ({
    gameId: g.gameId,
    season: g.season,
    p: g.pModel,
    y: g.y,
    seg: { qbChange: false, heavyInjury: false, shortRest: false, neutral: g.neutral, stage: "" },
  }));

/**
 * @param models in order; each is compared with the one before it
 */
export async function marketLines(
  games: readonly BenchGame[],
  models: readonly { name: string; forecaster: Forecaster }[],
  market: Forecaster,
  train: readonly number[],
  test: number,
  hoursBefore: number,
  seed: number,
): Promise<MarketLine[]> {
  const out: MarketLine[] = [];
  const split = declareSplit(train, [test]);
  for (const m of models) {
    const evaluation = await evaluateModel(
      games,
      m.forecaster,
      market,
      { decision: { kind: "offset", hoursBefore }, split },
      seed,
    );
    const prev = out.at(-1);
    out.push({
      name: m.name,
      evaluation,
      bias: bucketBias(evaluation.games, seed),
      slope: slopeCi(
        evaluation.games.map((g) => ({ p: g.pModel, y: g.y })),
        seed,
        500,
      ),
      vsPrevious: prev
        ? pairedDelta(asPooled(evaluation.games), asPooled(prev.evaluation.games), seed)
        : null,
    });
  }
  return out;
}
