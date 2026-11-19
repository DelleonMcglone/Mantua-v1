/**
 * Task 002 (D-153) — one model against the market: the whole evaluation
 * for one decision rule, as data. The report and the artifact render this;
 * nothing here formats. Pure apart from the forecasters it calls.
 */

import { calibrationFit } from "../calibration/logistic.ts";
import {
  expectedCalibrationError,
  reliabilityTable,
  sharpness,
} from "../calibration/reliability.ts";
import type { BenchGame, Forecaster } from "./forecaster.ts";
import { collectForecasts, type Dropped, type HarnessConfig, type ScoredGame } from "./harness.ts";
import {
  accuracy,
  brier,
  brierSkillScore,
  logLoss,
  pairedLosses,
  type Pair,
} from "../calibration/scores.ts";
import {
  disagreementTopDecile,
  favouriteBuckets,
  favouriteSide,
  segmentBy,
  weekRange,
  type Disagreement,
  type SegmentStat,
} from "./segments.ts";
import { significance, type Significance } from "./significance.ts";

export interface Scores {
  brier: number | null;
  logLoss: number | null;
  accuracy: number | null;
}

export interface CalibrationBlock {
  table: ReturnType<typeof reliabilityTable>;
  ece: number | null;
  fit: ReturnType<typeof calibrationFit>;
  sharpness: ReturnType<typeof sharpness>;
}

export interface ModelEvaluation {
  model: { source: string; version: string };
  market: { source: string; version: string };
  config: HarnessConfig;
  n: number;
  dropped: Dropped;
  overall: {
    model: Scores;
    market: Scores;
    brierSkill: number | null;
    logLossDiff: number | null;
  };
  significance: Significance;
  calibration: { model: CalibrationBlock; market: CalibrationBlock };
  segments: {
    favourite: SegmentStat[];
    weekRange: SegmentStat[];
    favouriteSide: SegmentStat[];
    season: SegmentStat[];
    disagreement: Disagreement;
  };
  games: ScoredGame[];
}

const scores = (pairs: readonly Pair[]): Scores => ({
  brier: brier(pairs),
  logLoss: logLoss(pairs),
  accuracy: accuracy(pairs),
});

const calibration = (pairs: readonly Pair[]): CalibrationBlock => ({
  table: reliabilityTable(pairs),
  ece: expectedCalibrationError(pairs),
  fit: calibrationFit(pairs),
  sharpness: sharpness(pairs),
});

/**
 * Evaluate one forecaster against the market under one decision rule.
 * @param seed bootstrap seed (the run records it)
 */
export async function evaluateModel(
  games: readonly BenchGame[],
  model: Forecaster,
  market: Forecaster,
  config: HarnessConfig,
  seed?: number,
): Promise<ModelEvaluation> {
  const { games: scored, dropped } = await collectForecasts(games, model, market, config);
  const mp = scored.map((g) => ({ p: g.pModel, y: g.y }));
  const kp = scored.map((g) => ({ p: g.pMarket, y: g.y }));
  const m = scores(mp);
  const k = scores(kp);
  return {
    model: { source: model.source, version: model.version },
    market: { source: market.source, version: market.version },
    config,
    n: scored.length,
    dropped,
    overall: {
      model: m,
      market: k,
      brierSkill: m.brier !== null && k.brier !== null ? brierSkillScore(m.brier, k.brier) : null,
      logLossDiff: m.logLoss !== null && k.logLoss !== null ? m.logLoss - k.logLoss : null,
    },
    significance: significance(pairedLosses(scored), seed),
    calibration: { model: calibration(mp), market: calibration(kp) },
    segments: {
      favourite: favouriteBuckets(scored),
      weekRange: segmentBy(scored, weekRange),
      favouriteSide: segmentBy(scored, favouriteSide),
      season: segmentBy(scored, (g) => String(g.season)),
      disagreement: disagreementTopDecile(scored),
    },
    games: scored,
  };
}
