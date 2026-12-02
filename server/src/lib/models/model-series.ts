/**
 * Task 005 — every independent model, specialist and v_adjustments as
 * per-game forecasts at one decision time, walk-forward over `tests`
 * (each test season fitted on the seasons from FIRST up to the one
 * before). Split out of the model run in Task 006 so live recording can
 * forecast the current season's games with exactly the backtested code:
 * walk-forward predicts every game of a test season, played or not.
 * Task 007's vault passes a fixed training window (`SeriesPlan`): every
 * model is fitted once on 2001–2005 and forecasts the vault unchanged.
 */

import { LegacyEstimatorForecaster } from "../benchmark/model-adapters.ts";
import type { AdjustContext } from "../adjust/context.ts";
import { runEloGrid } from "../adjust/elo-tune.ts";
import { buildFeatures, OFFSET_MS, type FeatureRow } from "../adjust/features.ts";
import { estimatePlayProbs } from "../adjust/play-probs.ts";
import type { DecisionMode } from "../adjust/qb-adjust.ts";
import { runFold, walkForwardFolds } from "../adjust/walk-forward.ts";
import type { EffIndex } from "./efficiency-indep.ts";
import { walkForward, type WalkForward } from "./fit-select.ts";
import { efficiencyCandidates, marginCandidates, teamStatsCandidates } from "./indep-rows.ts";
import { buildSeries, type Series } from "./model-eval.ts";
import { runSpecialists, type SpecialistRun } from "./specialists.ts";
import type { TeamStatGame } from "./team-stats.ts";
import type { TrainPlan } from "../vault/seasons.ts";

export const FIRST = 2016;

/** Which seasons feed the fits (Task 007 adds the vault's frozen window). */
export interface SeriesPlan {
  /** Training seasons: a rolling start (walk-forward) or one fixed window. */
  train: TrainPlan;
  /** First season with feature rows. */
  firstRowSeason: number;
  /** Seasons the injury play probabilities are estimated on. */
  playProbSeasons: readonly number[];
}

/** The development plan every task from 004 on used: walk-forward from 2016. */
export const DEV_PLAN: SeriesPlan = {
  train: FIRST,
  firstRowSeason: FIRST,
  playProbSeasons: [2016, 2017, 2018, 2019, 2020],
};

export interface ModelExtra {
  eff: EffIndex;
  teamStats: readonly TeamStatGame[];
  closing: ReadonlyMap<string, number>;
}

export interface ModelSeries {
  rows: FeatureRow[];
  spec: SpecialistRun;
  indep: Record<string, WalkForward>;
  series: Series[];
}

export async function buildModelSeries(
  ctx: AdjustContext,
  extra: ModelExtra,
  mode: DecisionMode,
  tests: readonly number[],
  plan: SeriesPlan = DEV_PLAN,
): Promise<ModelSeries> {
  const offset = OFFSET_MS[mode];
  const games = ctx.games.filter((g) => g.season >= plan.firstRowSeason);
  const runs = runEloGrid(ctx.games, offset);
  const probs = estimatePlayProbs(ctx, plan.playProbSeasons);
  const rows = await buildFeatures(
    ctx,
    games,
    mode,
    runs[0]?.points ?? new Map(),
    new LegacyEstimatorForecaster(ctx.games, { homeAdvantageBps: 0 }),
    probs,
  );
  const spec = runSpecialists(rows, runs, tests, plan.train);
  const inputs = {
    allGames: ctx.games,
    games,
    eff: extra.eff,
    teamStats: extra.teamStats,
    kickoffOf: ctx.kickoffOf,
    offsetMs: offset,
  };
  const indep: Record<string, WalkForward> = {
    "margin-rating": walkForward(marginCandidates(inputs), tests, plan.train),
    efficiency: walkForward(efficiencyCandidates(inputs), tests, plan.train),
    "team-stats-logistic": walkForward(teamStatsCandidates(inputs), tests, plan.train),
  };
  const adjSpec = { name: "v_adjustments", components: ["strength_elo", "hfa", "qb"] as const };
  const vadj = new Map<string, number>();
  for (const fold of walkForwardFolds(tests, plan.train))
    for (const [id, p] of runFold(rows, runs, fold, [adjSpec]).predictions.get("v_adjustments") ??
      [])
      vadj.set(id, p);
  const series = buildSeries(indep, spec, vadj);
  return { rows, spec, indep, series };
}
