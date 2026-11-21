/**
 * Task 015 — the price source, measured from Task 012's stored
 * top-of-book history. The best ask is read on a grid every
 * FILL_HORIZON_MS (the last stored change at or before each grid point);
 * each step is one pair, its change ask(t + H) − ask(t). Pairs are grouped
 * by the liquidity bucket of the spread at t:
 *   tight ≤ 0.01 < medium ≤ 0.03 < wide.
 * The spread is the root mean square change (no drift assumed). A bucket
 * with fewer than MIN_PRICE_PAIRS pairs is not measured. Pure.
 */

import { FILL_HORIZON_MS } from "./constants.ts";

export type Bucket = "tight" | "medium" | "wide";
export interface TopRow {
  t: number;
  bid: number | null;
  ask: number | null;
}
export type PriceRisk = Record<Bucket, { sd: number; pairs: number }>;

/** Prices are decimals: 0.51 − 0.50 is 0.010000000000000009. */
const EPS = 1e-9;

/** @param spread ask − bid, or null without both sides */
export const bucketOf = (spread: number | null): Bucket =>
  spread === null
    ? "wide"
    : spread <= 0.01 + EPS
      ? "tight"
      : spread <= 0.03 + EPS
        ? "medium"
        : "wide";

/**
 * @param series each contract's stored top-of-book changes, ascending
 * @param horizonMs the fill horizon
 */
export function priceRisk(
  series: readonly (readonly TopRow[])[],
  horizonMs: number = FILL_HORIZON_MS,
): PriceRisk {
  const acc: Record<Bucket, number[]> = { tight: [], medium: [], wide: [] };
  for (const rows of series) {
    const first = rows.at(0);
    const last = rows.at(-1);
    if (!first || !last) continue;
    let k = 0;
    const at = (t: number): TopRow => {
      while (k + 1 < rows.length && (rows[k + 1]?.t ?? Infinity) <= t) k += 1;
      return rows[k] ?? first;
    };
    for (let t = first.t; t + horizonMs <= last.t; t += horizonMs) {
      const a = at(t);
      const b = at(t + horizonMs);
      if (a.ask === null || b.ask === null) continue;
      acc[bucketOf(a.bid === null ? null : a.ask - a.bid)].push(b.ask - a.ask);
    }
  }
  const rms = (xs: number[]) =>
    xs.length ? Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length) : 0;
  return {
    tight: { sd: rms(acc.tight), pairs: acc.tight.length },
    medium: { sd: rms(acc.medium), pairs: acc.medium.length },
    wide: { sd: rms(acc.wide), pairs: acc.wide.length },
  };
}
