/**
 * Task 002 (D-153) — calibration and sharpness.
 *
 * Reliability table over ten equal-width bins (p = 1 lands in the last);
 * expected calibration error as the count-weighted mean |mean p − hit
 * rate|; calibration slope and intercept from a logistic regression of the
 * outcome on logit(p) by Newton's method (slope 1, intercept 0 is perfect;
 * slope > 1 means the forecaster is too timid); sharpness as the histogram
 * of forecasts and the mean distance from one half. Pure.
 */

import { LOG_LOSS_EPS, type Pair } from "./metrics.ts";

export const BINS = 10;

export interface ReliabilityBin {
  fromP: number;
  toP: number;
  n: number;
  meanP: number | null;
  hitRate: number | null;
}

const binOf = (p: number): number => Math.min(BINS - 1, Math.max(0, Math.floor(p * BINS)));

export function reliabilityTable(pairs: readonly Pair[]): ReliabilityBin[] {
  const sums = Array.from({ length: BINS }, () => ({ n: 0, p: 0, y: 0 }));
  for (const { p, y } of pairs) {
    const b = sums[binOf(p)];
    b.n += 1;
    b.p += p;
    b.y += y;
  }
  return sums.map((b, i) => ({
    fromP: i / BINS,
    toP: (i + 1) / BINS,
    n: b.n,
    meanP: b.n === 0 ? null : b.p / b.n,
    hitRate: b.n === 0 ? null : b.y / b.n,
  }));
}

export function expectedCalibrationError(pairs: readonly Pair[]): number | null {
  if (pairs.length === 0) return null;
  let s = 0;
  for (const b of reliabilityTable(pairs)) {
    if (b.n > 0) s += b.n * Math.abs((b.meanP as number) - (b.hitRate as number));
  }
  return s / pairs.length;
}

export interface CalibrationFit {
  slope: number;
  intercept: number;
  iterations: number;
}

const logit = (p: number): number => {
  const q = Math.min(1 - LOG_LOSS_EPS, Math.max(LOG_LOSS_EPS, p));
  return Math.log(q / (1 - q));
};

/** Logistic regression y ~ intercept + slope · logit(p); null when it cannot be fitted. */
export function calibrationFit(pairs: readonly Pair[]): CalibrationFit | null {
  if (pairs.length < 2 || pairs.every((q) => q.y === 1) || pairs.every((q) => q.y === 0))
    return null;
  const x = pairs.map((q) => logit(q.p));
  let a = 0;
  let b = 1;
  for (let it = 1; it <= 100; it += 1) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (let i = 0; i < x.length; i += 1) {
      const xi = x[i];
      const mu = 1 / (1 + Math.exp(-(a + b * xi)));
      const r = pairs[i].y - mu;
      const w = mu * (1 - mu);
      g0 += r;
      g1 += r * xi;
      h00 += w;
      h01 += w * xi;
      h11 += w * xi * xi;
    }
    const det = h00 * h11 - h01 * h01;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b) > 1e3) return null;
    if (Math.abs(da) < 1e-10 && Math.abs(db) < 1e-10)
      return { slope: b, intercept: a, iterations: it };
  }
  return { slope: b, intercept: a, iterations: 100 };
}

export interface Sharpness {
  /** Forecast counts per reliability bin. */
  histogram: number[];
  meanDistanceFromHalf: number | null;
}

export function sharpness(pairs: readonly Pair[]): Sharpness {
  const histogram = Array.from({ length: BINS }, () => 0);
  for (const { p } of pairs) histogram[binOf(p)] = (histogram[binOf(p)] ?? 0) + 1;
  return {
    histogram,
    meanDistanceFromHalf:
      pairs.length === 0 ? null : pairs.reduce((s, q) => s + Math.abs(q.p - 0.5), 0) / pairs.length,
  };
}
