/**
 * Task 015 — interval summaries of simulation draws. The percentile method
 * is Task 008's (linear interpolation between order statistics), moved
 * here so there is one implementation; 008 re-exports it.
 */

import type { Levels } from "./types.ts";

/**
 * Linear-interpolation quantile of sorted values.
 * @param sorted ascending values
 * @param q the quantile in [0, 1]
 */
export function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return (sorted[lo] ?? NaN) + ((sorted[hi] ?? NaN) - (sorted[lo] ?? NaN)) * (pos - lo);
}

/**
 * The central `level` percentile interval.
 * @param xs values, any order
 * @param level e.g. 0.95
 * @returns [low, high], or null with no values
 */
export function percentileInterval(xs: readonly number[], level: number): [number, number] | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const a = (1 - level) / 2;
  return [quantile(s, a), quantile(s, 1 - a)];
}

/**
 * The 50, 80 and 95% intervals of a set of draws.
 * @param draws at least one value
 */
export function intervals(draws: readonly number[]): Levels {
  const at = (l: number): [number, number] => percentileInterval(draws, l) ?? [NaN, NaN];
  return { "50": at(0.5), "80": at(0.8), "95": at(0.95) };
}

/** @param iv an interval @returns its width */
export const width = (iv: readonly [number, number]): number => iv[1] - iv[0];
