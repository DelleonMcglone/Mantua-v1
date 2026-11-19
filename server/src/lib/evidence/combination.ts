/**
 * Task 007 — out-of-sample combination gain and paired losses.
 *
 * `fitCombination` fits, on development games only, the market alone
 * (y ~ a + b · logit market) and the market plus the model (the
 * encompassing regression). `combinationGain` applies both, unchanged, to
 * other games and measures per game: loss(market + model) − loss(market
 * alone), for log loss and Brier. Negative means adding the model helped.
 * The mean gets a seeded bootstrap interval and a one-sided p-value
 * (H1: mean < 0) from the Diebold–Mariano statistic at lag 0.
 * `pairedVsMarket` compares the model's own forecasts with the market's,
 * per game, two-sided. The training rows are guarded: no vault season may
 * be fitted on. Pure.
 */

import { ridgeLogistic } from "../adjust/ridge.ts";
import { dieboldMariano } from "../benchmark/significance.ts";
import { bootstrapMeanCi } from "../calibration/bootstrap.ts";
import { lossBrier, lossLog } from "../calibration/scores.ts";
import { normalCdf } from "../calibration/spiegelhalter.ts";
import { assertTrainable } from "../vault/seasons.ts";
import { combinedP, designRow, type MarketRow } from "./encompassing.ts";

export interface Combination {
  n: number;
  marketOnly: number[];
  withModel: number[];
}

export interface DiffStat {
  mean: number;
  ci: [number, number];
  statistic: number | null;
  p: number;
}

export interface Opts {
  seed: number;
  resamples: number;
}

/** Fit both combinations on development rows (never vault seasons). */
export function fitCombination(rows: readonly MarketRow[]): Combination | null {
  assertTrainable(new Set(rows.map((r) => r.season)), "fitCombination");
  const fitOn = (k: number) =>
    ridgeLogistic(
      rows.map((r) => ({ x: designRow(r).slice(0, k), y: r.y })),
      { lambda: 0, unpenalized: Array.from({ length: k }, (_, i) => i) },
    );
  const a = fitOn(2);
  const b = fitOn(3);
  return a && b ? { n: rows.length, marketOnly: a.beta, withModel: b.beta } : null;
}

/**
 * @param oneSided true: p for H1 mean < 0; false: two-sided
 */
function stat(diffs: readonly number[], o: Opts, oneSided: boolean): DiffStat {
  const ci = bootstrapMeanCi(diffs, { seed: o.seed, resamples: o.resamples });
  const dm = dieboldMariano(diffs);
  const p = dm ? (oneSided ? normalCdf(dm.statistic) : dm.pValue) : 1;
  return {
    mean: ci?.mean ?? 0,
    ci: ci ? [ci.lo, ci.hi] : [0, 0],
    statistic: dm?.statistic ?? null,
    p,
  };
}

export interface Gain {
  n: number;
  logLoss: DiffStat;
  brier: DiffStat;
}

/** Per-game loss of market + model minus market alone, both fitted elsewhere. */
export function combinationGain(rows: readonly MarketRow[], fit: Combination, o: Opts): Gain {
  const ll: number[] = [];
  const br: number[] = [];
  for (const r of rows) {
    const pc = combinedP(fit.withModel, r);
    const pm = combinedP(fit.marketOnly, r);
    ll.push(lossLog(pc, r.y) - lossLog(pm, r.y));
    br.push(lossBrier(pc, r.y) - lossBrier(pm, r.y));
  }
  return { n: rows.length, logLoss: stat(ll, o, true), brier: stat(br, o, true) };
}

/** Per-game loss of the model's own forecast minus the market's (positive: market better). */
export function pairedVsMarket(rows: readonly MarketRow[], o: Opts): Gain {
  return {
    n: rows.length,
    logLoss: stat(
      rows.map((r) => lossLog(r.model, r.y) - lossLog(r.market, r.y)),
      o,
      false,
    ),
    brier: stat(
      rows.map((r) => lossBrier(r.model, r.y) - lossBrier(r.market, r.y)),
      o,
      false,
    ),
  };
}
