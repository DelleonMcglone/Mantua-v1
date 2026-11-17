/**
 * Task 004 — the numbers, results only: pooled walk-forward predictions
 * per version, their scores and calibration slope with an interval, the
 * paired per-game difference between two versions with a seeded
 * bootstrap interval, and the same restricted to a segment. Pure.
 */

import { slopeCi } from "../benchmark/bias.ts";
import { brier, logLoss, type Pair } from "../benchmark/metrics.ts";
import { bootstrapMeanCi, type MeanCi } from "../benchmark/significance.ts";
import type { FeatureRow } from "./features.ts";

export interface Pooled {
  gameId: string;
  season: number;
  p: number;
  y: 0 | 1;
  seg: FeatureRow["seg"];
}

/** Join predictions (gameId → p) with the rows' outcomes and segments; ties and open games drop. */
export function pool(
  predictions: ReadonlyMap<string, number>,
  rows: readonly FeatureRow[],
): Pooled[] {
  const out: Pooled[] = [];
  for (const r of rows) {
    const p = predictions.get(r.gameId);
    if (p === undefined || r.y === null) continue;
    out.push({ gameId: r.gameId, season: r.season, p, y: r.y, seg: r.seg });
  }
  return out;
}

export interface ScoreLine {
  n: number;
  brier: number | null;
  logLoss: number | null;
  slope: MeanCi | null;
}

export function scoreLine(rows: readonly Pooled[], seed: number): ScoreLine {
  const pairs: Pair[] = rows.map((r) => ({ p: r.p, y: r.y }));
  return {
    n: pairs.length,
    brier: brier(pairs),
    logLoss: logLoss(pairs),
    slope: slopeCi(pairs, seed, 500),
  };
}

export interface PairedDelta {
  n: number;
  brier: MeanCi | null;
  logLoss: MeanCi | null;
}

const ll = (p: number, y: 0 | 1) =>
  -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, y === 1 ? p : 1 - p)));

/** a − b per game on the games both scored (negative: a better). */
export function pairedDelta(
  a: readonly Pooled[],
  b: readonly Pooled[],
  seed: number,
  keep: (r: Pooled) => boolean = () => true,
): PairedDelta {
  const byId = new Map(b.map((r) => [r.gameId, r]));
  const db: number[] = [];
  const dl: number[] = [];
  for (const r of a) {
    const o = byId.get(r.gameId);
    if (!o || !keep(r)) continue;
    db.push((r.p - r.y) ** 2 - (o.p - o.y) ** 2);
    dl.push(ll(r.p, r.y) - ll(o.p, o.y));
  }
  return {
    n: db.length,
    brier: bootstrapMeanCi(db, { seed }),
    logLoss: bootstrapMeanCi(dl, { seed }),
  };
}

/** Keep a component when removing it makes Brier worse with an interval above 0. */
export const helps = (removedMinusFull: PairedDelta): boolean =>
  (removedMinusFull.brier?.lo ?? 0) > 0;
