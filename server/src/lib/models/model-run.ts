/**
 * Task 005 — every independent model and specialist at one decision time:
 * feature rows (Task 004's builder), the Elo grid, the specialists, the
 * three independent models and v_adjustments as a reference, all
 * walk-forward over 2018–2025 (trained from 2016); then each series'
 * evaluation, the 2025 comparison with the consensus through the Task 002
 * harness, and the error and disagreement correlation matrices. Nothing is
 * combined or weighted.
 */

import type { Forecaster } from "../benchmark/forecaster.ts";
import { LegacyEstimatorForecaster } from "../benchmark/model-adapters.ts";
import { precomputedForecaster } from "../adjust/adj-forecaster.ts";
import { marketLines, type MarketLine } from "../adjust/adj-market.ts";
import type { AdjustContext } from "../adjust/context.ts";
import { runEloGrid } from "../adjust/elo-tune.ts";
import { buildFeatures, OFFSET_MS } from "../adjust/features.ts";
import { estimatePlayProbs } from "../adjust/play-probs.ts";
import type { DecisionMode } from "../adjust/qb-adjust.ts";
import { runFold, walkForwardFolds } from "../adjust/walk-forward.ts";
import { disagreementCorrelation, errorCorrelation, type Matrix } from "./diversity.ts";
import type { EffIndex } from "./efficiency-indep.ts";
import { walkForward, type WalkForward } from "./fit-select.ts";
import { efficiencyCandidates, marginCandidates, teamStatsCandidates } from "./indep-rows.ts";
import { buildSeries, evaluateSeries, POOLED, type SeriesResult } from "./model-eval.ts";
import { runSpecialists, type SpecialistRun } from "./specialists.ts";
import type { TeamStatGame } from "./team-stats.ts";

export const TESTS = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
export const FIRST = 2016;

export interface ModelsResult {
  mode: DecisionMode;
  results: SeriesResult[];
  market2025: MarketLine[];
  errors: Matrix;
  disagreements: Matrix;
  indepFolds: Record<string, WalkForward["folds"]>;
  specialists: SpecialistRun["folds"];
}

export async function runModels(
  ctx: AdjustContext,
  extra: {
    eff: EffIndex;
    teamStats: readonly TeamStatGame[];
    closing: ReadonlyMap<string, number>;
  },
  mode: DecisionMode,
  market: Forecaster,
  seed: number,
): Promise<ModelsResult> {
  const offset = OFFSET_MS[mode];
  const games = ctx.games.filter((g) => g.season >= FIRST);
  const runs = runEloGrid(ctx.games, offset);
  const probs = estimatePlayProbs(ctx, [2016, 2017, 2018, 2019, 2020]);
  const rows = await buildFeatures(
    ctx,
    games,
    mode,
    runs[0]?.points ?? new Map(),
    new LegacyEstimatorForecaster(ctx.games, { homeAdvantageBps: 0 }),
    probs,
  );
  const spec = runSpecialists(rows, runs, TESTS, FIRST);
  const inputs = {
    allGames: ctx.games,
    games,
    eff: extra.eff,
    teamStats: extra.teamStats,
    kickoffOf: ctx.kickoffOf,
    offsetMs: offset,
  };
  const indep: Record<string, WalkForward> = {
    "margin-rating": walkForward(marginCandidates(inputs), TESTS, FIRST),
    efficiency: walkForward(efficiencyCandidates(inputs), TESTS, FIRST),
    "team-stats-logistic": walkForward(teamStatsCandidates(inputs), TESTS, FIRST),
  };
  const adjSpec = { name: "v_adjustments", components: ["strength_elo", "hfa", "qb"] as const };
  const vadj = new Map<string, number>();
  for (const fold of walkForwardFolds(TESTS, FIRST))
    for (const [id, p] of runFold(rows, runs, fold, [adjSpec]).predictions.get("v_adjustments") ??
      [])
      vadj.set(id, p);
  const series = buildSeries(indep, spec, vadj);
  const consensus2025 = new Map<string, number>();
  for (const g of games.filter((x) => x.season === 2025)) {
    const f = await market.predict(g.gameId, g.kickoffMs - offset);
    if (f) consensus2025.set(g.gameId, f.pHomeWin);
  }
  const results = series.map((s) => evaluateSeries(s, rows, extra.closing, consensus2025, seed));
  const train = Array.from({ length: 2025 - FIRST }, (_, i) => FIRST + i);
  const forecasters = series.map((s) => ({
    name: s.name,
    forecaster: precomputedForecaster(
      s.name,
      `${s.name}:${mode}`,
      ctx.games,
      s.predictions,
      offset,
    ),
  }));
  const market2025 = await marketLines(
    ctx.games,
    forecasters,
    market,
    train,
    2025,
    offset / 3_600_000,
    seed,
  );
  const pooledIds = new Set(
    rows.filter((r) => POOLED.includes(r.season) && r.y !== null).map((r) => r.gameId),
  );
  const only = (m: ReadonlyMap<string, number>) =>
    new Map([...m].filter(([id]) => pooledIds.has(id)));
  const probSeries = new Map(
    series.filter((s) => !s.speaking).map((s) => [s.name, only(s.predictions)]),
  );
  const outcomes = new Map(rows.filter((r) => r.y !== null).map((r) => [r.gameId, r.y as 0 | 1]));
  return {
    mode,
    results,
    market2025,
    errors: errorCorrelation(
      new Map([...probSeries, ["closing market", only(extra.closing)]]),
      outcomes,
    ),
    disagreements: disagreementCorrelation(probSeries, only(extra.closing)),
    indepFolds: Object.fromEntries(Object.entries(indep).map(([k, v]) => [k, v.folds])),
    specialists: spec.folds,
  };
}
