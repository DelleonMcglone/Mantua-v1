/**
 * Task 007 — every candidate's forecasts for one setup and decision time:
 * the nine Task 004–005 models through the backtested pipeline
 * (`buildModelSeries`) and the five Task 003 estimator versions through
 * theirs (`forecasterForVersion`). A setup names its training plan; the
 * vault's is one fixed window, 2001–2005, so every model is fitted once
 * before the vault and forecasts it unchanged, with results inside the
 * vault used only as in-season inputs (Elo updates, records, form), as a
 * live forecaster would. Training seasons pass the vault guard; a setup
 * that would train on the vault throws.
 */

import type { FeatureRow } from "../adjust/features.ts";
import type { DecisionMode } from "../adjust/qb-adjust.ts";
import { declareThreeWaySplit } from "../benchmark/oos.ts";
import { forecasterForVersion } from "../benchmark/version-forecaster.ts";
import { MODEL_VERSIONS } from "../benchmark/versions.ts";
import type { AdjustContext } from "../adjust/context.ts";
import { buildModelSeries, type ModelExtra } from "../models/model-series.ts";
import type { TrainPlan } from "./seasons.ts";

export interface Setup {
  name: string;
  /** The models' training plan. */
  plan: TrainPlan;
  /** Seasons forecast. */
  tests: number[];
  firstRowSeason: number;
  playProbSeasons: number[];
  /** Task 003 versions: weights are pinned; calibrators are fitted on `calibrationSeasons`. */
  task003: { trainSeasons: number[]; calibrationSeasons: number[] };
}

export interface Forecasts {
  mode: DecisionMode;
  /** Feature rows (outcome, kickoff, segment flags) of every game. */
  rows: FeatureRow[];
  /** forecaster → game id → home-win probability. */
  byModel: Map<string, Map<string, number>>;
  kind: Map<string, string>;
}

const HOURS: Record<DecisionMode, number> = { report: 24, inactives: 1 };

/**
 * @returns the 14 candidates' forecasts for the setup's test seasons at one decision time
 */
export async function frozenForecasts(
  ctx: AdjustContext,
  extra: ModelExtra,
  setup: Setup,
  mode: DecisionMode,
): Promise<Forecasts> {
  const { rows, series } = await buildModelSeries(ctx, extra, mode, setup.tests, {
    train: setup.plan,
    firstRowSeason: setup.firstRowSeason,
    playProbSeasons: setup.playProbSeasons,
  });
  const byModel = new Map<string, Map<string, number>>();
  const kind = new Map<string, string>();
  for (const s of series) {
    byModel.set(s.name, new Map(s.predictions));
    kind.set(s.name, s.kind);
  }
  const split = declareThreeWaySplit(
    setup.task003.trainSeasons,
    setup.task003.calibrationSeasons,
    setup.tests,
  );
  const decision = { kind: "offset" as const, hoursBefore: HOURS[mode] };
  const targets = ctx.games.filter((g) => setup.tests.includes(g.season));
  for (const v of Object.values(MODEL_VERSIONS)) {
    const f = await forecasterForVersion(v, ctx.games, split, decision);
    const m = new Map<string, number>();
    for (const g of targets) {
      const p = await f.predict(g.gameId, g.kickoffMs - decision.hoursBefore * 3_600_000);
      if (p) m.set(g.gameId, p.pHomeWin);
    }
    byModel.set(v.name, m);
    kind.set(v.name, "estimator version (Task 003)");
  }
  return { mode, rows: rows.filter((r) => setup.tests.includes(r.season)), byModel, kind };
}

/** Development seasons for the combination fits: walk-forward from 2016, scored 2021–2025. */
export const DEV_SETUP: Setup = {
  name: "development",
  plan: 2016,
  tests: [2021, 2022, 2023, 2024, 2025],
  firstRowSeason: 2016,
  playProbSeasons: [2016, 2017, 2018, 2019, 2020],
  task003: { trainSeasons: [2016, 2017, 2018], calibrationSeasons: [2019, 2020] },
};

/** The vault: fitted once on 2001–2005, forecasting 2006–2009. */
export const VAULT_SETUP: Setup = {
  name: "vault",
  plan: { fixed: [2001, 2002, 2003, 2004, 2005] },
  tests: [2006, 2007, 2008, 2009],
  firstRowSeason: 2001,
  playProbSeasons: [2001, 2002, 2003, 2004, 2005],
  task003: { trainSeasons: [2001, 2002, 2003], calibrationSeasons: [2004, 2005] },
};

/** Rehearsals of the vault pipeline on seasons outside the vault. */
export const REHEARSALS: Record<string, Setup> = {
  "early-era": {
    name: "rehearsal: fitted 2001–2003, forecasting 2004–2005 (the vault's data era, no market)",
    plan: { fixed: [2001, 2002, 2003] },
    tests: [2004, 2005],
    firstRowSeason: 2001,
    playProbSeasons: [2001, 2002, 2003],
    task003: { trainSeasons: [2001], calibrationSeasons: [2002, 2003] },
  },
  "with-market": {
    name: "rehearsal: fitted 2011–2013, forecasting 2014–2015 (closing lines present)",
    plan: { fixed: [2011, 2012, 2013] },
    tests: [2014, 2015],
    firstRowSeason: 2011,
    playProbSeasons: [2011, 2012, 2013],
    task003: { trainSeasons: [2011], calibrationSeasons: [2012, 2013] },
  },
};
