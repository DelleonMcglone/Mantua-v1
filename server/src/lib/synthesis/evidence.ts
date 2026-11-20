/**
 * Task 008 — the per-game uncertainty readings: the percentile interval of
 * the bootstrapped probabilities, the eligible models' disagreement, and
 * the "evidence to disagree with the market" flag. The flag is true only
 * when at least one model is eligible and the 95% interval of the
 * synthesized probability excludes the market's probability; a gap whose
 * interval includes the market is noise, not an edge. Pure.
 */

import type { Disagreement } from "./types.ts";

export const INTERVAL_LEVEL = 0.95;

/** Linear-interpolation quantile of sorted values. */
function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** @returns the central `level` percentile interval, or null with no values */
export function percentileInterval(
  xs: readonly number[],
  level = INTERVAL_LEVEL,
): [number, number] | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const a = (1 - level) / 2;
  return [quantile(s, a), quantile(s, 1 - a)];
}

/**
 * @param interval the synthesized probability's interval
 * @param market the market probability
 * @param eligible how many models are eligible
 */
export function evidenceFlag(
  interval: readonly [number, number] | null,
  market: number,
  eligible: number,
): boolean {
  if (eligible === 0 || interval === null) return false;
  return interval[0] > market || interval[1] < market;
}

/** @returns spread of the eligible models' probabilities; null with fewer than two */
export function disagreement(ps: readonly number[]): Disagreement | null {
  if (ps.length < 2) return null;
  const mean = ps.reduce((s, p) => s + p, 0) / ps.length;
  const sd = Math.sqrt(ps.reduce((s, p) => s + (p - mean) ** 2, 0) / (ps.length - 1));
  return { n: ps.length, sd, range: Math.max(...ps) - Math.min(...ps) };
}
