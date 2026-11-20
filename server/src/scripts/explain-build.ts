/**
 * Task 009 — every model's factor terms for one decision time and set of
 * test seasons, rebuilt next to the backtested run without changing any
 * model (the frozen code hashes stay as they are): the series is built
 * exactly as Tasks 005–008 build it, then each family's terms are rebuilt
 * from what the run fitted (lib/explain/terms/). Returns the series, the
 * feature rows and model → game id → terms.
 */

import type { DecisionMode } from "../lib/adjust/qb-adjust.ts";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { runEloGrid } from "../lib/adjust/elo-tune.ts";
import { declareThreeWaySplit } from "../lib/benchmark/oos.ts";
import { forecasterForVersion } from "../lib/benchmark/version-forecaster.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import {
  efficiencyCandidates,
  marginCandidates,
  teamStatsCandidates,
} from "../lib/models/indep-rows.ts";
import { buildModelSeries, type ModelSeries, type SeriesPlan } from "../lib/models/model-series.ts";
import { indepTerms } from "../lib/explain/terms/indep.ts";
import { legacyTerms } from "../lib/explain/terms/legacy.ts";
import { specialistTerms } from "../lib/explain/terms/specialist.ts";
import { vadjTerms } from "../lib/explain/terms/vadj.ts";
import type { ModelTerms } from "../lib/explain/vocabulary.ts";
import type { ModelData } from "./models-data.ts";

export interface Task003Split {
  trainSeasons: number[];
  calibrationSeasons: number[];
}

export interface Built009 {
  series: ModelSeries;
  terms: Map<string, Map<string, ModelTerms>>;
  /** Task 003 versions' final probabilities (game id → p), for the comparison. */
  versionP: Map<string, Map<string, number>>;
}

export async function buildTerms(
  data: ModelData,
  mode: DecisionMode,
  tests: readonly number[],
  plan: SeriesPlan,
  task003: Task003Split,
): Promise<Built009> {
  const { ctx } = data;
  const offset = OFFSET_MS[mode];
  const extra = {
    eff: { linesBySeason: data.linesBySeason, kickoffOf: ctx.kickoffOf },
    teamStats: data.teamStats,
    closing: data.closing,
  };
  const series = await buildModelSeries(ctx, extra, mode, tests, plan);
  const runs = runEloGrid(ctx.games, offset);
  const terms = specialistTerms(series.rows, runs, series.spec, plan.train);
  const vadj = series.series.find((s) => s.name === "v_adjustments");
  terms.set(
    "v_adjustments",
    vadjTerms(series.rows, runs, tests, plan.train, new Map(vadj?.predictions ?? [])),
  );
  const inputs = {
    allGames: ctx.games,
    games: ctx.games.filter((g) => g.season >= plan.firstRowSeason),
    eff: extra.eff,
    teamStats: data.teamStats,
    kickoffOf: ctx.kickoffOf,
    offsetMs: offset,
  };
  const builders = {
    "margin-rating": marginCandidates,
    efficiency: efficiencyCandidates,
    "team-stats-logistic": teamStatsCandidates,
  };
  for (const [name, make] of Object.entries(builders))
    terms.set(name, indepTerms(name, series.indep[name], make(inputs), ctx.games, offset));
  const split = declareThreeWaySplit(task003.trainSeasons, task003.calibrationSeasons, tests);
  const decision = { kind: "offset" as const, hoursBefore: offset / 3_600_000 };
  const targets = ctx.games.filter((g) => tests.includes(g.season));
  const versionP = new Map<string, Map<string, number>>();
  for (const v of Object.values(MODEL_VERSIONS)) {
    const f = await forecasterForVersion(v, ctx.games, split, decision);
    const m = new Map<string, ModelTerms>();
    const ps = new Map<string, number>();
    for (const g of targets) {
      const asOf = g.kickoffMs - offset;
      const pr = await f.predict(g.gameId, asOf);
      if (!pr) continue;
      const raw =
        typeof pr.metadata.rawPHomeWin === "number" ? pr.metadata.rawPHomeWin : pr.pHomeWin;
      m.set(g.gameId, legacyTerms(v.name, ctx.games, g, asOf, v.overrides, pr.pHomeWin, raw));
      ps.set(g.gameId, pr.pHomeWin);
    }
    terms.set(v.name, m);
    versionP.set(v.name, ps);
  }
  return { series, terms, versionP };
}
