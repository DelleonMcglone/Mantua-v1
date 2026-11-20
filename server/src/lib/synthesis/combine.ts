/**
 * Task 008 — the combination formula, in log-odds and anchored on the
 * market: logit p = a + b · logit p_market + Σ w_i · t_i. The production
 * form fixes a = 0 and b = 1, so weights of 0 return the market exactly.
 * Pure.
 */

import { toLogit } from "./terms.ts";
import type { Weights } from "./types.ts";

/** The market alone: a = 0, b = 1, no model terms. */
export const MARKET_ONLY: Weights = Object.freeze({ a: 0, b: 1, w: Object.freeze({}) });

/**
 * @param wts fitted weights
 * @param market market home-win probability
 * @param terms model → term t_i (missing models contribute 0)
 */
export function synthLogit(
  wts: Weights,
  market: number,
  terms: Readonly<Record<string, number>>,
): number {
  let z = wts.a + wts.b * toLogit(market);
  for (const [m, w] of Object.entries(wts.w)) z += w * (terms[m] ?? 0);
  return z;
}

/** The synthesized home-win probability. */
export function synthP(
  wts: Weights,
  market: number,
  terms: Readonly<Record<string, number>>,
): number {
  if (Object.keys(wts.w).length === 0 && wts.a === 0 && wts.b === 1) return market;
  return 1 / (1 + Math.exp(-synthLogit(wts, market, terms)));
}

/** @returns model → w_i · t_i, each model's contribution in log-odds */
export function contributions(
  wts: Weights,
  terms: Readonly<Record<string, number>>,
): Record<string, number> {
  return Object.fromEntries(Object.entries(wts.w).map(([m, w]) => [m, w * (terms[m] ?? 0)]));
}
