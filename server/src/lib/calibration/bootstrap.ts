/**
 * Task 006 — the seeded bootstrap every interval in the codebase uses:
 * resample games with replacement, recompute, take the percentile
 * interval. `bootstrapMeanCi` for means of per-game values (paired loss
 * differences); `bootstrapStatCi` for any statistic of a resample given its
 * game indexes (Brier, log loss, ECE, the calibration slope). Resamples
 * that cannot produce a value (a slope on one outcome) are dropped; the
 * interval needs at least half of them. Deterministic for a seed. Pure.
 */

import { seededRandom } from "./random.ts";

export const DEFAULT_SEED = 20261116;
export const DEFAULT_RESAMPLES = 2000;

export interface MeanCi {
  mean: number;
  lo: number;
  hi: number;
}

export interface CiOptions {
  resamples?: number;
  seed?: number;
  level?: number;
  /** Fewest resamples that must produce a value (default: half). */
  minValid?: number;
}

const pick = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)))];

/**
 * Seeded percentile interval of a mean of per-game values.
 * @param xs per-game values (e.g. paired loss differences)
 * @returns the mean and its interval, or null with no values
 */
export function bootstrapMeanCi(xs: readonly number[], opts: CiOptions = {}): MeanCi | null {
  if (xs.length === 0) return null;
  const n = xs.length;
  const rnd = seededRandom(opts.seed ?? DEFAULT_SEED);
  const resamples = opts.resamples ?? DEFAULT_RESAMPLES;
  const means: number[] = [];
  for (let r = 0; r < resamples; r += 1) {
    let s = 0;
    for (let i = 0; i < n; i += 1) s += xs[Math.floor(rnd() * n)];
    means.push(s / n);
  }
  means.sort((a, b) => a - b);
  const alpha = (1 - (opts.level ?? 0.95)) / 2;
  return {
    mean: xs.reduce((s, x) => s + x, 0) / n,
    lo: pick(means, alpha),
    hi: pick(means, 1 - alpha),
  };
}

/**
 * Percentile intervals of several statistics from one set of game
 * resamples (common random numbers: every statistic sees the same
 * resamples). Each component drops the resamples where it is null.
 * @param n number of games
 * @param stats the statistics of a resample, given its game indexes
 */
export function bootstrapStatsCi(
  n: number,
  stats: (idx: number[]) => readonly (number | null)[],
  opts: CiOptions = {},
): ({ lo: number; hi: number } | null)[] {
  if (n === 0) return [];
  const rnd = seededRandom(opts.seed ?? DEFAULT_SEED);
  const resamples = opts.resamples ?? DEFAULT_RESAMPLES;
  const values: number[][] = [];
  for (let r = 0; r < resamples; r += 1) {
    const idx = Array.from({ length: n }, () => Math.floor(rnd() * n));
    stats(idx).forEach((v, k) => {
      values[k] ??= [];
      if (v !== null && Number.isFinite(v)) values[k].push(v);
    });
  }
  const alpha = (1 - (opts.level ?? 0.95)) / 2;
  return values.map((vs) => {
    if (vs.length < (opts.minValid ?? resamples / 2)) return null;
    vs.sort((a, b) => a - b);
    return { lo: pick(vs, alpha), hi: pick(vs, 1 - alpha) };
  });
}

/** One statistic's percentile interval over game resamples (see `bootstrapStatsCi`). */
export function bootstrapStatCi(
  n: number,
  stat: (idx: number[]) => number | null,
  opts: CiOptions = {},
): { lo: number; hi: number } | null {
  return bootstrapStatsCi(n, (idx) => [stat(idx)], opts).at(0) ?? null;
}
