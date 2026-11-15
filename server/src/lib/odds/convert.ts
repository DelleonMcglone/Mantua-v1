/**
 * Task 001 (D-152) — odds to probabilities, and the vig out.
 *
 * Implied probability from a raw price (American or decimal), then one of
 * two documented de-vig rules applied to a market's sides:
 *   proportional — divide each side by the sum (the D-129 baseline);
 *   additive     — subtract the overround equally from each side.
 * Both return sides that sum to one, or null when a price is not a price
 * or the result would leave (0, 1). Pure; no rounding to bps here — the
 * store keeps seven decimals and callers round for display.
 */

export const DE_VIG_METHODS = ["proportional", "additive"] as const;
export type DeVigMethod = (typeof DE_VIG_METHODS)[number];

const isProb = (p: number): boolean => Number.isFinite(p) && p > 0 && p < 1;

/**
 * American price → implied probability (vig included).
 * @param price integer American odds, |price| ≥ 100 (−150, +130)
 * @returns probability in (0, 1), or null for a value that is not American odds
 */
export function americanToImplied(price: number): number | null {
  if (!Number.isFinite(price) || !Number.isInteger(price) || Math.abs(price) < 100) return null;
  return price < 0 ? -price / (-price + 100) : 100 / (price + 100);
}

/**
 * Decimal price → implied probability (vig included).
 * @param price decimal odds, strictly greater than 1 (1.91)
 */
export function decimalToImplied(price: number): number | null {
  if (!Number.isFinite(price) || price <= 1) return null;
  return 1 / price;
}

/** Sum of the implied sides minus one (0.0348 for −150 / +130). */
export function overround(implied: readonly number[]): number {
  return implied.reduce((s, p) => s + p, 0) - 1;
}

/**
 * Remove the vig from a market's implied sides.
 * @param implied one implied probability per side, two or more
 * @param method `proportional` or `additive`
 * @returns the no-vig sides in the same order (sum 1), or null when any side
 *   is invalid or the method pushes a side out of (0, 1)
 */
export function deVig(implied: readonly number[], method: DeVigMethod): number[] | null {
  if (implied.length < 2 || !implied.every(isProb)) return null;
  const total = implied.reduce((s, p) => s + p, 0);
  const out =
    method === "proportional"
      ? implied.map((p) => p / total)
      : implied.map((p) => p - (total - 1) / implied.length);
  return out.every(isProb) ? out : null;
}

export interface TwoWayNoVig {
  home: number;
  away: number;
  homeImplied: number;
  awayImplied: number;
  overround: number;
  method: DeVigMethod;
}

/**
 * A two-way moneyline from raw American prices to no-vig probabilities.
 * @param homePrice American price on the home side
 * @param awayPrice American price on the away side
 * @returns both sides, the implied sides and the overround; null if unusable
 */
export function twoWayNoVig(
  homePrice: number,
  awayPrice: number,
  method: DeVigMethod,
): TwoWayNoVig | null {
  const h = americanToImplied(homePrice);
  const a = americanToImplied(awayPrice);
  if (h === null || a === null) return null;
  const fair = deVig([h, a], method);
  if (!fair) return null;
  const [home, away] = fair as [number, number];
  return { home, away, homeImplied: h, awayImplied: a, overround: overround([h, a]), method };
}
