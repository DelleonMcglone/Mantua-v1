/**
 * Task 012 (D-164) — which markets the feed follows. A Polymarket NFL game
 * has about 56 moneyline / spread / total markets (34 spread and 21 total
 * lines). Following all of them is ~112 books a game, far more than the
 * cross-venue view needs and too much for the database quota. Kept per
 * game: the moneyline, and the `perFamily` spread and total markets with
 * at least `minLiquidityUsd` whose quoted spread is narrowest (ties: more
 * liquidity). The main line is the tightest book: ranking by liquidity
 * alone picked lines with books 15–19¢ wide (measured 2026-11-21). The
 * quoted spread only ranks; it is never stored or shown.
 */

import type { VenueContract } from "./model.ts";

export const MAIN_LINES_PER_FAMILY = 2;
export const MIN_LINE_LIQUIDITY_USD = 100;

/**
 * The contracts to follow.
 * @param cs every discovered contract
 * @param perFamily spread / total markets kept per game
 * @param minLiquidityUsd the venue's posted liquidity a line needs
 * @returns the moneyline contracts plus the main lines' contracts, input order kept
 */
export function selectMainLines(
  cs: readonly VenueContract[],
  perFamily = MAIN_LINES_PER_FAMILY,
  minLiquidityUsd = MIN_LINE_LIQUIDITY_USD,
): VenueContract[] {
  const keep = new Set<string>();
  const groups = new Map<string, Map<string, { liq: number; spread: number }>>();
  for (const c of cs) {
    if (c.marketKind === "moneyline") {
      keep.add(c.marketId);
      continue;
    }
    const liq = c.stats.liquidityUsd;
    if (liq === null || liq < minLiquidityUsd) continue;
    const key = `${c.eventId}/${c.marketKind}`;
    const g = groups.get(key) ?? new Map<string, { liq: number; spread: number }>();
    g.set(c.marketId, { liq, spread: c.quotedSpread ?? Infinity });
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    [...g.entries()]
      .sort((a, b) => a[1].spread - b[1].spread || b[1].liq - a[1].liq)
      .slice(0, perFamily)
      .forEach(([id]) => keep.add(id));
  }
  return cs.filter((c) => keep.has(c.marketId));
}
