/**
 * Task 008 — paired, per-game comparisons on the same games: forecaster A
 * minus forecaster B, for log loss and Brier, with a seeded bootstrap
 * interval and a two-sided Diebold–Mariano p-value. Negative means A was
 * better. Pure.
 */

import { dieboldMariano } from "../benchmark/significance.ts";
import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import { lossBrier, lossLog } from "../calibration/scores.ts";

export interface Paired {
  n: number;
  logLoss: (MeanCi & { p: number }) | null;
  brier: (MeanCi & { p: number }) | null;
}

export interface Outcome {
  gameId: string;
  y: 0 | 1 | null;
}

function stat(d: readonly number[], o: { seed: number; resamples: number }) {
  const ci = bootstrapMeanCi(d, o);
  return ci ? { ...ci, p: dieboldMariano(d)?.pValue ?? 1 } : null;
}

/**
 * @param a game id → probability of forecaster A
 * @param b game id → probability of forecaster B
 * @param games the games to compare on (only those both forecast, with an outcome)
 */
export function paired(
  a: ReadonlyMap<string, number>,
  b: ReadonlyMap<string, number>,
  games: readonly Outcome[],
  o: { seed: number; resamples: number },
): Paired {
  const ll: number[] = [];
  const br: number[] = [];
  for (const g of games) {
    const pa = a.get(g.gameId);
    const pb = b.get(g.gameId);
    if (pa === undefined || pb === undefined || g.y === null) continue;
    ll.push(lossLog(pa, g.y) - lossLog(pb, g.y));
    br.push(lossBrier(pa, g.y) - lossBrier(pb, g.y));
  }
  return { n: ll.length, logLoss: stat(ll, o), brier: stat(br, o) };
}

/** Mean log loss of a forecaster over the given games (those it forecast, with an outcome). */
export function meanLogLoss(
  p: ReadonlyMap<string, number>,
  games: readonly Outcome[],
): number | null {
  let s = 0;
  let n = 0;
  for (const g of games) {
    const x = p.get(g.gameId);
    if (x === undefined || g.y === null) continue;
    s += lossLog(x, g.y);
    n += 1;
  }
  return n ? s / n : null;
}
