/**
 * Task 006 — reliability: forecasts grouped into bins, each with its count,
 * mean forecast, hitRate home-win frequency and a Wilson 95% interval for
 * that frequency.
 *
 *   fixed     ten equal-width bins [0, 0.1) … [0.9, 1]; empty bins are kept
 *             (null mean, null interval) so the extremes show as empty.
 *   quantile  equal-count bins over the sorted forecasts; none is empty.
 * ECE = Σ (n_k / N)·|mean forecast − hitRate| over non-empty bins; MCE =
 * the largest gap among bins with at least `MIN_BIN_N` games (a 3-game
 * bin's gap is noise, not a calibration error). Bins under `MIN_BIN_N`
 * are flagged `small`. Pure.
 */

import type { Pair } from "./scores.ts";

export type Binning = "fixed" | "quantile";
export const MIN_BIN_N = 10;
const Z = 1.959963984540054;

export interface Bin {
  fromP: number;
  toP: number;
  n: number;
  meanP: number | null;
  hitRate: number | null;
  ci: { lo: number; hi: number } | null;
  small: boolean;
}

/** Wilson score interval for k successes in n trials. */
export function wilson(k: number, n: number, z = Z): { lo: number; hi: number } | null {
  if (n === 0) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}

function summarise(group: readonly Pair[], fromP: number, toP: number): Bin {
  const n = group.length;
  const k = group.filter((q) => q.y === 1).length;
  return {
    fromP,
    toP,
    n,
    meanP: n ? group.reduce((s, q) => s + q.p, 0) / n : null,
    hitRate: n ? k / n : null,
    ci: wilson(k, n),
    small: n < MIN_BIN_N,
  };
}

/** Group pairs into `k` bins by the chosen method. */
export function reliabilityBins(pairs: readonly Pair[], method: Binning, k = 10): Bin[] {
  if (method === "fixed") {
    const groups: Pair[][] = Array.from({ length: k }, () => []);
    for (const q of pairs) groups[Math.min(k - 1, Math.max(0, Math.floor(q.p * k)))].push(q);
    return groups.map((g, i) => summarise(g, i / k, (i + 1) / k));
  }
  const sorted = [...pairs].sort((a, b) => a.p - b.p);
  const n = sorted.length;
  const out: Bin[] = [];
  for (let i = 0; i < k; i += 1) {
    const g = sorted.slice(Math.floor((i * n) / k), Math.floor(((i + 1) * n) / k));
    if (g.length) out.push(summarise(g, g[0].p, g[g.length - 1].p));
  }
  return out;
}

export interface CalibrationErrors {
  ece: number | null;
  mce: number | null;
  /** Non-empty bins below MIN_BIN_N games. */
  smallBins: number;
}

/** @returns ECE over non-empty bins, MCE over bins of MIN_BIN_N+ games, and the count of smaller bins */
export function calibrationErrors(bins: readonly Bin[]): CalibrationErrors {
  const filled = bins.filter((b) => b.n > 0);
  const total = filled.reduce((s, b) => s + b.n, 0);
  const gap = (b: Bin) => Math.abs((b.meanP as number) - (b.hitRate as number));
  const big = filled.filter((b) => !b.small);
  return {
    ece: total ? filled.reduce((s, b) => s + b.n * gap(b), 0) / total : null,
    mce: big.length ? Math.max(...big.map(gap)) : null,
    smallBins: filled.length - big.length,
  };
}

/** Forecast counts per fixed bin (sharpness). */
export const histogram = (pairs: readonly Pair[], k = 10): number[] =>
  reliabilityBins(pairs, "fixed", k).map((b) => b.n);

/** ECE over ten fixed bins: the single-number form the older reports print. */
export const expectedCalibrationError = (pairs: readonly Pair[]): number | null =>
  calibrationErrors(reliabilityBins(pairs, "fixed", 10)).ece;

export const BINS = 10;
/** The ten fixed bins: the table the Task 002 reports print. */
export const reliabilityTable = (pairs: readonly Pair[]): Bin[] =>
  reliabilityBins(pairs, "fixed", BINS);
export type ReliabilityBin = Bin;

export interface Sharpness {
  /** Forecast counts per fixed bin. */
  histogram: number[];
  meanDistanceFromHalf: number | null;
}

/** How far forecasts move from one half, as a histogram and a mean distance. */
export const sharpness = (pairs: readonly Pair[]): Sharpness => ({
  histogram: histogram(pairs, BINS),
  meanDistanceFromHalf: pairs.length
    ? pairs.reduce((t, q) => t + Math.abs(q.p - 0.5), 0) / pairs.length
    : null,
});
