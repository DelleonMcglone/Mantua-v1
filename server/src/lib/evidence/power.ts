/**
 * Task 007 — how many games a test needs. For a per-game loss
 * difference with standard deviation σ and a true mean improvement δ, a
 * test at level α (one- or two-sided) with power 1 − β needs
 *   n = ((z_{1−α/sides} + z_{1−β}) · σ / δ)²
 * games; the smallest improvement detectable with n games is the same
 * formula solved for δ. Normal approximation, games independent.
 * `normalQuantile` is Acklam's rational approximation (relative error
 * below 1.2·10⁻⁹). Pure.
 */

const A = [
  -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
  -3.066479806614716e1, 2.506628277459239,
];
const B = [
  -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
  -1.328068155288572e1,
];
const C = [
  -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
  4.374664141464968, 2.938163982698783,
];
const D = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];

/** Inverse of the standard normal CDF, for 0 < p < 1. */
export function normalQuantile(p: number): number {
  const poly = (c: readonly number[], x: number) => c.reduce((s, k) => s * x + k, 0);
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    return poly(C, q) / (poly(D, q) * q + 1);
  }
  if (p > 1 - 0.02425) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -poly(C, q) / (poly(D, q) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (poly(A, r) * q) / (poly(B, r) * r + 1);
}

export interface PowerInput {
  sigma: number;
  alpha: number;
  power: number;
  sides: 1 | 2;
}

const zSum = (i: PowerInput) => normalQuantile(1 - i.alpha / i.sides) + normalQuantile(i.power);

/** @returns games needed to detect a mean improvement `delta` */
export const requiredN = (i: PowerInput & { delta: number }): number =>
  Math.ceil(((zSum(i) * i.sigma) / i.delta) ** 2 - 1e-9);

/** @returns the smallest mean improvement detectable with `n` games */
export const minDetectable = (i: PowerInput & { n: number }): number =>
  (zSum(i) * i.sigma) / Math.sqrt(i.n);
