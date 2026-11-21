/**
 * Task 012 (D-164) — which markets the feed follows. A Polymarket NFL game
 * has about 56 moneyline / spread / total markets (34 spread and 21 total
 * lines). Following all of them is ~112 books a game, far more than the
 * cross-venue view needs and too much for the database quota. Kept per
 * game: the moneyline, and the `perFamily` most liquid spread markets and
 * total markets with at least `minLiquidityUsd`. Liquidity, not price,
 * decides, so no untimestamped price is ever used.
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
  const groups = new Map<string, Map<string, number>>();
  for (const c of cs) {
    if (c.marketKind === "moneyline") {
      keep.add(c.marketId);
      continue;
    }
    const liq = c.stats.liquidityUsd;
    if (liq === null || liq < minLiquidityUsd) continue;
    const key = `${c.eventId}/${c.marketKind}`;
    const g = groups.get(key) ?? new Map<string, number>();
    g.set(c.marketId, liq);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    [...g.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, perFamily)
      .forEach(([id]) => keep.add(id));
  }
  return cs.filter((c) => keep.has(c.marketId));
}
