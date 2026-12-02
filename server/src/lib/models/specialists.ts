/**
 * Task 005 — the five specialists, each a standalone forecaster built on
 * the Task 004 feature rows (one shared module; nothing re-derived here).
 *
 * Elo specialist: team strength only — the walk-forward Elo difference
 * (parameters chosen on training seasons) plus a constant home edge, fitted
 * as logit p = a + b·elo. It is the documented BASELINE of the other four.
 * Each adjusting specialist adds a log-odds adjustment β·x to that
 * baseline, fitted with the baseline as a fixed offset and NO intercept,
 * so a game where all its inputs are 0 gets an adjustment of exactly 0 and
 * is reported `silent` ("nothing to say") rather than as a forecast:
 *   qb       — QB value of the expected starter vs the starters behind the rating
 *   injury   — expected starter-level non-QB absences by group, OL cluster
 *   rest     — rest difference, bye, short week, travel, time zones, early West
 *   home     — designated home team at a neutral site, abroad, post-2020 era
 */

import type { FeatureRow } from "../adjust/features.ts";
import { chooseElo, type EloRun } from "../adjust/elo-tune.ts";
import { withElo } from "../adjust/walk-forward.ts";
import { predictLogit } from "../adjust/ridge.ts";
import { selectAndFit, trainSeasonsFor, type Fitted, type ModelRow } from "./fit-select.ts";
import type { TrainPlan } from "../vault/seasons.ts";

export const SPECIALISTS = {
  qb: ["qbAdj"],
  injury: ["injOL", "injSKILL", "injDL", "injLB", "injDB", "olCluster"],
  rest: ["restDiff", "byeDiff", "shortDiff", "awayKm1000", "tzShift", "earlyWest"],
  home: ["neutralHome", "international", "homePost2020"],
} as const;
export type SpecialistName = keyof typeof SPECIALISTS;

export interface SpecialistOutput {
  p: number;
  /** Log-odds added to the Elo baseline (0 for the baseline itself). */
  adjustment: number;
  baselineP: number;
  silent: boolean;
}

export interface SpecialistRun {
  /** "elo" and each specialist → gameId → output, for the test seasons. */
  outputs: Map<string, Map<string, SpecialistOutput>>;
  folds: { test: number; elo: EloRun["params"]; fits: Record<string, Fitted | null> }[];
}

const toRows = (rows: readonly FeatureRow[], offset?: (r: FeatureRow) => number): ModelRow[] =>
  rows.map((r) => ({
    gameId: r.gameId,
    season: r.season,
    y: r.y,
    x: r.x,
    ...(offset ? { offset: offset(r) } : {}),
  }));

/** True when every input of the specialist is exactly 0 for this game. */
export const isSilent = (name: SpecialistName, x: Record<string, number>): boolean =>
  SPECIALISTS[name].every((c) => (x[c] ?? 0) === 0);

export function runSpecialists(
  rows: readonly FeatureRow[],
  runs: readonly EloRun[],
  tests: readonly number[],
  first: TrainPlan,
): SpecialistRun {
  const outputs = new Map<string, Map<string, SpecialistOutput>>([
    ["elo", new Map()],
    ...Object.keys(SPECIALISTS).map((k) => [k, new Map<string, SpecialistOutput>()] as const),
  ]);
  const folds: SpecialistRun["folds"] = [];
  for (const test of tests) {
    const train = trainSeasonsFor(test, first);
    const elo = chooseElo(runs, train);
    const r = withElo(rows, elo);
    const base = selectAndFit(
      [
        {
          key: "elo",
          rows: toRows(r),
          columns: ["const", "eloLogit"],
          free: ["const", "eloLogit"],
        },
      ],
      train,
    );
    const fits: Record<string, Fitted | null> = { elo: base };
    folds.push({ test, elo: elo.params, fits });
    if (!base) continue;
    const baseLogit = (x: FeatureRow) =>
      predictLogit(
        base.beta,
        base.columns.map((c) => x.x[c] ?? 0),
      );
    const testRows = r.filter((x) => x.season === test);
    for (const x of testRows) {
      const bp = 1 / (1 + Math.exp(-baseLogit(x)));
      outputs.get("elo")?.set(x.gameId, { p: bp, adjustment: 0, baselineP: bp, silent: false });
    }
    for (const name of Object.keys(SPECIALISTS) as SpecialistName[]) {
      const fit = selectAndFit(
        [{ key: name, rows: toRows(r, baseLogit), columns: SPECIALISTS[name], free: [] }],
        train,
      );
      fits[name] = fit;
      if (!fit) continue;
      for (const x of testRows) {
        const adjustment = predictLogit(
          fit.beta,
          fit.columns.map((c) => x.x[c] ?? 0),
        );
        const b = baseLogit(x);
        outputs.get(name)?.set(x.gameId, {
          p: 1 / (1 + Math.exp(-(b + adjustment))),
          adjustment,
          baselineP: 1 / (1 + Math.exp(-b)),
          silent: isSilent(name, x.x),
        });
      }
    }
  }
  return { outputs, folds };
}
