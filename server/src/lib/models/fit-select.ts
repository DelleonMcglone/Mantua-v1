/**
 * Task 005 — the one fitting procedure every independent model and
 * specialist shares, time-aware by construction.
 *
 * A model offers candidate configurations, each a set of rows (one per
 * game, features already built from data public at the decision time).
 * For a test season N: the training seasons are every season from the
 * first to N − 1; the configuration and ridge penalty are chosen on an
 * inner split of those seasons (fit on all but the last two — or the last
 * one when only two exist — score the held-back ones); the winner is refit
 * on all training seasons and predicts N. Seasons are never shuffled; a
 * fold that would train on its own test season throws. Pure.
 */

import { predictLogit, ridgeLogistic } from "../adjust/ridge.ts";
import { brier as brierOf } from "../calibration/scores.ts";
import { assertTrainable, trainFor, type TrainPlan } from "../vault/seasons.ts";

export interface ModelRow {
  gameId: string;
  season: number;
  y: 0 | 1 | null;
  x: Record<string, number>;
  /** Fixed log-odds the fit adds without a coefficient (specialists' baseline). */
  offset?: number;
}

export interface Candidate {
  key: string;
  rows: readonly ModelRow[];
  columns: readonly string[];
  /** Columns left unpenalised (the intercept, the main strength term). */
  free: readonly string[];
}

export interface Fitted {
  key: string;
  lambda: number;
  columns: readonly string[];
  beta: number[];
}

export const LAMBDAS = [0.1, 1, 3, 10, 30, 100] as const;

/** The training seasons for a test season under a plan (Task 007: rolling or fixed; never the vault). */
export const trainSeasonsFor = (test: number, first: TrainPlan): number[] => trainFor(test, first);

const fit = (c: Candidate, seasons: readonly number[], lambda: number): Fitted | null => {
  const rows = c.rows.filter((r) => r.y !== null && seasons.includes(r.season));
  const f = ridgeLogistic(
    rows.map((r) => ({
      x: c.columns.map((k) => r.x[k] ?? 0),
      y: r.y as 0 | 1,
      offset: r.offset ?? 0,
    })),
    { lambda, unpenalized: c.columns.flatMap((k, i) => (c.free.includes(k) ? [i] : [])) },
  );
  return f ? { key: c.key, lambda, columns: c.columns, beta: f.beta } : null;
};

export const predictP = (f: Fitted, r: ModelRow): number =>
  1 /
  (1 +
    Math.exp(
      -predictLogit(
        f.beta,
        f.columns.map((k) => r.x[k] ?? 0),
        r.offset ?? 0,
      ),
    ));

const brier = (f: Fitted, rows: readonly ModelRow[]): number =>
  brierOf(rows.flatMap((r) => (r.y === null ? [] : [{ p: predictP(f, r), y: r.y }]))) ??
  Number.POSITIVE_INFINITY;

/** Choose configuration and penalty on the training seasons, refit on all of them. */
export function selectAndFit(cands: readonly Candidate[], train: readonly number[]): Fitted | null {
  assertTrainable(train, "selectAndFit");
  const sorted = [...train].sort((a, b) => a - b);
  const hold = sorted.slice(sorted.length > 2 ? -2 : -1);
  const inner = sorted.filter((s) => !hold.includes(s));
  let best: { c: Candidate; lambda: number; score: number } | null = null;
  for (const c of cands)
    for (const lambda of LAMBDAS) {
      const f = inner.length ? fit(c, inner, lambda) : null;
      const score = f
        ? brier(
            f,
            c.rows.filter((r) => hold.includes(r.season)),
          )
        : Number.POSITIVE_INFINITY;
      if (!best || score < best.score) best = { c, lambda, score };
    }
  return best ? fit(best.c, sorted, best.lambda) : null;
}

export interface WalkForward {
  predictions: Map<string, number>;
  folds: { test: number; train: number[]; fitted: Fitted | null }[];
}

/** Predict each test season from a fit on the seasons before it. */
export function walkForward(
  cands: readonly Candidate[],
  tests: readonly number[],
  first: TrainPlan,
): WalkForward {
  const predictions = new Map<string, number>();
  const folds: WalkForward["folds"] = [];
  for (const test of tests) {
    const train = trainSeasonsFor(test, first);
    if (train.includes(test)) throw new Error("fold trains on its own test season");
    const fitted = selectAndFit(cands, train);
    folds.push({ test, train, fitted });
    if (!fitted) continue;
    const rows = cands.find((c) => c.key === fitted.key)?.rows ?? [];
    for (const r of rows) if (r.season === test) predictions.set(r.gameId, predictP(fitted, r));
  }
  return { predictions, folds };
}
