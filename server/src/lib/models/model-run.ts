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
import { precomputedForecaster } from "../adjust/adj-forecaster.ts";
import { marketLines, type MarketLine } from "../adjust/adj-market.ts";
import type { AdjustContext } from "../adjust/context.ts";
import { OFFSET_MS, type FeatureRow } from "../adjust/features.ts";
import type { DecisionMode } from "../adjust/qb-adjust.ts";
import { disagreementCorrelation, errorCorrelation, type Matrix } from "./diversity.ts";
import type { WalkForward } from "./fit-select.ts";
import { evaluateSeries, POOLED, type Series, type SeriesResult } from "./model-eval.ts";
import { buildModelSeries, FIRST, type ModelExtra } from "./model-series.ts";
import type { SpecialistRun } from "./specialists.ts";

export { FIRST };
export const TESTS = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

export interface ModelsResult {
  mode: DecisionMode;
  results: SeriesResult[];
  market2025: MarketLine[];
  errors: Matrix;
  disagreements: Matrix;
  indepFolds: Record<string, WalkForward["folds"]>;
  specialists: SpecialistRun["folds"];
  /** Per-game forecasts, feature rows and the 2025 consensus, for Task 006's scorecards. */
  series: Series[];
  rows: FeatureRow[];
  consensus2025: Map<string, number>;
}

export async function runModels(
  ctx: AdjustContext,
  extra: ModelExtra,
  mode: DecisionMode,
  market: Forecaster,
  seed: number,
): Promise<ModelsResult> {
  const offset = OFFSET_MS[mode];
  const games = ctx.games.filter((g) => g.season >= FIRST);
  const { rows, spec, indep, series } = await buildModelSeries(ctx, extra, mode, TESTS);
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
    series,
    rows,
    consensus2025,
  };
}
