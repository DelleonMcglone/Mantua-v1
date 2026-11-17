/**
 * Task 006 — Spiegelhalter's z-test of calibration (1986).
 *
 * Z = Σ (y − p)(1 − 2p) / √Σ (1 − 2p)² p (1 − p), two-sided normal
 * p-value. Under perfect calibration Z is approximately standard normal.
 * Assumptions: outcomes independent across games; the forecasts were fixed
 * before the outcomes (out-of-sample, never fitted on the same games);
 * enough games for the normal approximation (≥ 30 here, else no test).
 * It tests calibration only — a well-calibrated coin flip passes. Pure.
 */

import type { Pair } from "./scores.ts";

/** Standard normal CDF (Abramowitz–Stegun 7.1.26). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

export interface SpiegelhalterTest {
  z: number;
  p: number;
  n: number;
}

/** @returns Z, its two-sided p-value and n; null when every forecast is 0.5 (nothing to test) */
export function spiegelhalter(pairs: readonly Pair[]): SpiegelhalterTest | null {
  let num = 0;
  let den = 0;
  for (const { p, y } of pairs) {
    num += (y - p) * (1 - 2 * p);
    den += (1 - 2 * p) ** 2 * p * (1 - p);
  }
  if (den <= 0) return null;
  const z = num / Math.sqrt(den);
  return { z, p: 2 * (1 - normalCdf(Math.abs(z))), n: pairs.length };
}
