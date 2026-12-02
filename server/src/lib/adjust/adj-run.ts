/**
 * Task 004 — the whole evaluation for one decision time.
 *
 * Builds the feature rows (seasons 2016 on), runs the Elo grid, fits
 * every version, every one-component ablation of the full model and the
 * team-specific home-field experiment in walk-forward folds (test 2021–
 * 2025, train from 2016 to the season before), applies the keep rule to
 * form `v_adjustments`, and scores v_fix, v_a1–v_a4 and v_adjustments
 * against the market on 2025 at the same decision time. Play
 * probabilities come from 2016–2020, inside every fold's training window.
 */

import type { Forecaster } from "../benchmark/forecaster.ts";
import { LegacyEstimatorForecaster } from "../benchmark/model-adapters.ts";
import { pool, type Pooled } from "./adj-eval.ts";
import { precomputedForecaster } from "./adj-forecaster.ts";
import { marketLines, type MarketLine } from "./adj-market.ts";
import { VERSIONS, type Component, type Spec } from "./adj-models.ts";
import { keepComponents, type KeepDecision } from "./adj-keep.ts";
import type { AdjustContext } from "./context.ts";
import { runEloGrid, type EloRun } from "./elo-tune.ts";
import { buildFeatures, OFFSET_MS, type FeatureRow } from "./features.ts";
import { estimatePlayProbs, type PlayProbs } from "./play-probs.ts";
import type { DecisionMode } from "./qb-adjust.ts";
import { runFold, walkForwardFolds, type FoldResult } from "./walk-forward.ts";

export const TEST_SEASONS = [2021, 2022, 2023, 2024, 2025];
export const FIRST_TRAIN = 2016;
export const MARKET_SEASON = 2025;
const FULL = VERSIONS[VERSIONS.length - 1];

export interface ModeResult {
  mode: DecisionMode;
  probs: PlayProbs;
  rows: FeatureRow[];
  folds: FoldResult[];
  pooled: Map<string, Pooled[]>;
  keep: KeepDecision[];
  adjustments: Spec;
  market: MarketLine[];
}

const ablations = (): Spec[] =>
  FULL.components.map((c) => ({
    name: `without_${c}`,
    components: FULL.components.filter((x) => x !== c),
  }));

function teamHfa(rows: readonly FeatureRow[]): { rows: FeatureRow[]; extra: string[] } {
  const teams = [...new Set(rows.map((r) => r.homeTeam))].sort();
  return {
    rows: rows.map((r) => ({ ...r, x: { ...r.x, [`hfa_${r.homeTeam}`]: r.x["home"] ?? 0 } })),
    extra: teams.map((t) => `hfa_${t}`),
  };
}

function poolAll(
  folds: readonly FoldResult[],
  rows: readonly FeatureRow[],
  into: Map<string, Pooled[]>,
): void {
  for (const f of folds)
    for (const [name, preds] of f.predictions)
      into.set(name, [...(into.get(name) ?? []), ...pool(preds, rows)]);
}

export async function runMode(
  ctx: AdjustContext,
  mode: DecisionMode,
  market: Forecaster,
  seed: number,
): Promise<ModeResult> {
  const games = ctx.games.filter((g) => g.season >= FIRST_TRAIN);
  const probs = estimatePlayProbs(ctx, [2016, 2017, 2018, 2019, 2020]);
  const runs: EloRun[] = runEloGrid(ctx.games, OFFSET_MS[mode]);
  const strength = new LegacyEstimatorForecaster(ctx.games, { homeAdvantageBps: 0 });
  const rows = await buildFeatures(ctx, games, mode, runs[0]?.points ?? new Map(), strength, probs);
  const vfix = new LegacyEstimatorForecaster(ctx.games);
  const vfixPred = new Map<string, number>();
  for (const r of rows) {
    if (r.season < TEST_SEASONS[0]) continue;
    const f = await vfix.predict(r.gameId, r.kickoffMs - OFFSET_MS[mode]);
    if (f) vfixPred.set(r.gameId, f.pHomeWin);
  }
  const folds = walkForwardFolds(TEST_SEASONS, FIRST_TRAIN).map((fold) =>
    runFold(rows, runs, fold, [...VERSIONS, ...ablations()]),
  );
  const team = teamHfa(rows);
  const teamSpec: Spec = { name: "v_a2_team_hfa", components: VERSIONS[1].components };
  const teamFolds = walkForwardFolds(TEST_SEASONS, FIRST_TRAIN).map((fold) =>
    runFold(team.rows, runs, fold, [teamSpec], () => team.extra),
  );
  const pooled = new Map<string, Pooled[]>([["v_fix", pool(vfixPred, rows)]]);
  poolAll(folds, rows, pooled);
  poolAll(teamFolds, rows, pooled);
  const keep = keepComponents(pooled, FULL.components, seed);
  const adjustments: Spec = {
    name: "v_adjustments",
    components: keep.filter((k) => k.keep).map((k) => k.component as Component),
  };
  const adjFolds = walkForwardFolds(TEST_SEASONS, FIRST_TRAIN).map((fold) =>
    runFold(rows, runs, fold, [adjustments]),
  );
  poolAll(adjFolds, rows, pooled);
  const last = (fs: readonly FoldResult[], name: string) =>
    fs.find((f) => f.fold.test === MARKET_SEASON)?.predictions.get(name) ??
    new Map<string, number>();
  const named = [
    { name: "v_fix", preds: vfixPred },
    ...VERSIONS.map((v) => ({ name: v.name, preds: last(folds, v.name) })),
    { name: "v_adjustments", preds: last(adjFolds, "v_adjustments") },
  ];
  const train = Array.from({ length: MARKET_SEASON - FIRST_TRAIN }, (_, i) => FIRST_TRAIN + i);
  const models = named.map((m) => ({
    name: m.name,
    forecaster: precomputedForecaster(
      m.name,
      `${m.name}:${mode}`,
      ctx.games,
      m.preds,
      OFFSET_MS[mode],
    ),
  }));
  const marketRes = await marketLines(
    ctx.games,
    models,
    market,
    train,
    MARKET_SEASON,
    OFFSET_MS[mode] / 3_600_000,
    seed,
  );
  return {
    mode,
    probs,
    rows,
    folds: [...folds, ...teamFolds, ...adjFolds],
    pooled,
    keep,
    adjustments,
    market: marketRes,
  };
}
