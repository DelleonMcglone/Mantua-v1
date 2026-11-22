/**
 * Task 017 — the liquidity profile of one book at as_of: depth within
 * price bands from the mid on each side (contracts and dollars), the
 * spread, and how concentrated each side is. Books store aggregate price
 * levels, not single orders, so concentration is the share of a side's
 * depth sitting at its largest level: the nearest thing to "one big
 * order" the data shows. A book that is mostly one level is fragile.
 * Pure; reads the book only, and prices nothing.
 */

import { topOfBook } from "../venue-data/book.ts";
import type { BookLevel, OrderBook } from "../venue-data/model.ts";

/** Depth bands, in probability, measured from the mid. */
export const BANDS = [0.01, 0.02, 0.05] as const;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

export interface SideDepth {
  /** Per band: contracts and dollars resting within it. */
  bands: { band: number; contracts: number; usd: number }[];
  totalContracts: number;
  /** Share of the side's depth at its largest single level; null when empty. */
  concentration: number | null;
}

export interface BookProfile {
  mid: number | null;
  spread: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  crossed: boolean;
  bid: SideDepth;
  ask: SideDepth;
}

function side(levels: readonly BookLevel[], mid: number | null): SideDepth {
  const total = levels.reduce((a, l) => a + l.sizeContracts, 0);
  const biggest = Math.max(0, ...levels.map((l) => l.sizeContracts));
  return {
    bands: BANDS.map((band) => {
      const inside =
        mid === null ? [] : levels.filter((l) => Math.abs(l.price.prob - mid) <= band + 1e-9);
      return {
        band,
        contracts: r4(inside.reduce((a, l) => a + l.sizeContracts, 0)),
        usd: r4(inside.reduce((a, l) => a + l.sizeContracts * l.price.prob, 0)),
      };
    }),
    totalContracts: r4(total),
    concentration: total > 0 ? r4(biggest / total) : null,
  };
}

/** @param book the book at as_of (bids and asks best first) */
export function bookProfile(book: OrderBook): BookProfile {
  const top = topOfBook(book);
  return {
    mid: top.mid,
    spread: top.spread,
    bestBid: top.bestBid,
    bestAsk: top.bestAsk,
    crossed: top.bestBid !== null && top.bestAsk !== null && top.bestBid >= top.bestAsk,
    bid: side(book.bids, top.mid),
    ask: side(book.asks, top.mid),
  };
}

/**
 * Equivalent contracts across venues (Task 013 equivalence classes): total
 * depth per band and each venue's share.
 * @param profiles one profile per venue for the same equivalence class
 */
export function combineProfiles(profiles: readonly { venue: string; profile: BookProfile }[]) {
  return (["bid", "ask"] as const).map((s) => ({
    side: s,
    bands: BANDS.map((band, k) => {
      const per = profiles.map((p) => ({
        venue: p.venue,
        contracts: p.profile[s].bands[k]?.contracts ?? 0,
      }));
      const total = r4(per.reduce((a, x) => a + x.contracts, 0));
      return {
        band,
        totalContracts: total,
        shares: per.map((x) => ({
          venue: x.venue,
          share: total > 0 ? r4(x.contracts / total) : 0,
        })),
      };
    }),
  }));
}
