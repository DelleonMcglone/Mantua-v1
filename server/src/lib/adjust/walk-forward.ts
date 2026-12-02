/**
 * Task 004 — walk-forward evaluation: for each test season N, Elo
 * parameters, play probabilities' consumers, ridge penalties and every
 * coefficient are chosen on seasons before N only, then season N is
 * predicted. `assertNoTestInTrain` refuses any fold that would train on
 * its own test season. The fold's Elo choice is spliced into the feature
 * rows (`eloLogit`) without rebuilding them. Pure.
 */

import type { FeatureRow } from "./features.ts";
import { chooseElo, type EloRun } from "./elo-tune.ts";
import { fitSpec, predictRow, type FittedSpec, type Spec } from "./adj-models.ts";
import { assertTrainable, trainFor, type TrainPlan } from "../vault/seasons.ts";

export interface Fold {
  test: number;
  train: number[];
}

/** One fold per test season; `firstTrain` is a rolling start or a fixed window (Task 007). */
export function walkForwardFolds(testSeasons: readonly number[], firstTrain: TrainPlan): Fold[] {
  return testSeasons.map((test) => ({ test, train: trainFor(test, firstTrain) }));
}

export function assertNoTestInTrain(f: Fold): void {
  if (f.train.includes(f.test) || f.train.some((s) => s > f.test)) {
    throw new Error(
      `fold ${String(f.test)}: training seasons ${f.train.join(",")} include or follow the test season`,
    );
  }
}

export interface FoldResult {
  fold: Fold;
  elo: EloRun["params"];
  fits: Map<string, FittedSpec>;
  /** spec name → gameId → p(home) for the test season. */
  predictions: Map<string, Map<string, number>>;
}

/** Splice a fold's Elo choice into the rows. */
export function withElo(rows: readonly FeatureRow[], run: EloRun): FeatureRow[] {
  return rows.map((r) => {
    const e = run.points.get(r.gameId);
    return e ? { ...r, x: { ...r.x, eloLogit: (e.diff * Math.LN10) / 400 } } : r;
  });
}

export function runFold(
  rows: readonly FeatureRow[],
  runs: readonly EloRun[],
  fold: Fold,
  specs: readonly Spec[],
  extraFor: (s: Spec) => string[] = () => [],
): FoldResult {
  assertNoTestInTrain(fold);
  assertTrainable(fold.train, `fold ${String(fold.test)}`);
  const elo = chooseElo(runs, fold.train);
  const r = withElo(rows, elo);
  const fits = new Map<string, FittedSpec>();
  const predictions = new Map<string, Map<string, number>>();
  for (const spec of specs) {
    const fit = fitSpec(r, fold.train, spec, extraFor(spec));
    if (!fit) continue;
    fits.set(spec.name, fit);
    predictions.set(
      spec.name,
      new Map(r.filter((x) => x.season === fold.test).map((x) => [x.gameId, predictRow(fit, x)])),
    );
  }
  return { fold, elo: elo.params, fits, predictions };
}
