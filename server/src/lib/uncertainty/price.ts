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
/** Per bucket: the RMS change (`sd`), the mean signed change (`mean`, Task 016's delay cost) and the steps measured. */
export type PriceRisk = Record<Bucket, { sd: number; pairs: number; mean: number }>;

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

/** The measured steps per bucket, collected contract by contract. */
export type PriceSteps = Record<Bucket, number[]>;
export const noSteps = (): PriceSteps => ({ tight: [], medium: [], wide: [] });

/** Add the steps of some contracts; their rows are not kept. */
export function addPriceSteps(
  acc: PriceSteps,
  series: readonly (readonly TopRow[])[],
  horizonMs: number = FILL_HORIZON_MS,
): void {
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
}

/**
 * @param series each contract's stored top-of-book changes, ascending
 * @param horizonMs the fill horizon
 */
export function priceRisk(
  series: readonly (readonly TopRow[])[],
  horizonMs: number = FILL_HORIZON_MS,
): PriceRisk {
  const acc = noSteps();
  addPriceSteps(acc, series, horizonMs);
  return priceRiskOf(acc);
}

/** The risk by bucket over collected steps. */
export function priceRiskOf(acc: PriceSteps): PriceRisk {
  const stat = (xs: number[]) => ({
    sd: xs.length ? Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length) : 0,
    pairs: xs.length,
    mean: xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0,
  });
  return { tight: stat(acc.tight), medium: stat(acc.medium), wide: stat(acc.wide) };
}
