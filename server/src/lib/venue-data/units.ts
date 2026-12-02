/**
 * Task 012 (D-164) — price and size units. Venues post prices as decimal
 * strings; this module is the one place they become probabilities, and
 * the one place a level is sized in dollars.
 */

import type { BookLevel, Price, PriceUnit } from "./model.ts";

/** Probabilities are compared and stored to six decimals (venues post at most six). */
const SCALE = 1e6;

/**
 * Round a probability to the model's precision.
 * @param x any finite number
 * @returns x rounded to six decimals, so 0.42 − 0.40 is 0.02, not 0.0199…
 */
export const roundP = (x: number): number => Math.round(x * SCALE) / SCALE;

/**
 * A venue price string as a probability.
 * @param s the venue's decimal string ("0.915")
 * @returns the probability, or null when it is not a number in [0, 1]
 */
export function parseProb(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/**
 * A venue size string as a non-negative number of contracts.
 * @param s the venue's decimal string ("36025.01")
 * @returns the size, or null when it is not a finite number ≥ 0
 */
export function parseSize(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * A price as the model holds it.
 * @param native the venue's string
 * @param unit the venue's unit
 * @returns the price, or null when the string is not a valid probability
 */
export function price(native: string, unit: PriceUnit = "usd_per_share"): Price | null {
  const prob = parseProb(native);
  return prob === null ? null : { prob, native, unit };
}

/**
 * One book level from the venue's strings.
 * @param nativePrice price string, USD per $1 share
 * @param nativeSize size string, in shares (contracts)
 * @returns the level with its dollar size (price × contracts), or null when either is invalid
 */
export function level(nativePrice: string, nativeSize: string): BookLevel | null {
  const p = price(nativePrice);
  const size = parseSize(nativeSize);
  if (p === null || size === null) return null;
  return { price: p, sizeContracts: size, sizeUsd: roundP(p.prob * size) };
}
