/**
 * Task 012 (D-164) — the executable price of a size against one book.
 *
 * A buy walks the asks from the best (lowest) up; a sell walks the bids
 * from the best (highest) down. The result says what filled at which
 * price, the average and worst prices, what was available, and the impact
 * against the mid, signed as a cost: positive means worse than the mid for
 * the side taken. Fees are not applied; the per-level fills are returned
 * so a venue fee schedule can be applied later. Pure.
 */

import { topOfBook } from "./book.ts";
import type { OrderBook } from "./model.ts";
import { roundP } from "./units.ts";

export type TakeSide = "buy" | "sell";

export interface Fill {
  price: number;
  native: string;
  contracts: number;
  usd: number;
}

export interface ExecutablePrice {
  side: TakeSide;
  requestedContracts: number;
  filledContracts: number;
  unfilledContracts: number;
  /** Total contracts on the side walked. */
  availableContracts: number;
  complete: boolean;
  /** Dollars paid (buy) or received (sell), before fees. */
  notionalUsd: number;
  averagePrice: number | null;
  worstPrice: number | null;
  mid: number | null;
  impactVsMid: number | null;
  fills: Fill[];
}

/**
 * Walk a book.
 * @param book the book (bids and asks best first)
 * @param side `buy` takes asks, `sell` takes bids
 * @param sizeContracts how many contracts, > 0
 * @returns fills, averages and impact; prices null when nothing filled
 */
export function walkBook(book: OrderBook, side: TakeSide, sizeContracts: number): ExecutablePrice {
  if (!(sizeContracts > 0) || !Number.isFinite(sizeContracts)) {
    throw new Error("walkBook: size must be a positive number of contracts");
  }
  const levels = side === "buy" ? book.asks : book.bids;
  const fills: Fill[] = [];
  let left = sizeContracts;
  for (const l of levels) {
    if (left <= 0) break;
    const take = Math.min(left, l.sizeContracts);
    fills.push({
      price: l.price.prob,
      native: l.price.native,
      contracts: take,
      usd: roundP(take * l.price.prob),
    });
    left = roundP(left - take);
  }
  const filled = roundP(sizeContracts - left);
  const notional = roundP(fills.reduce((a, f) => a + f.usd, 0));
  const average = filled > 0 ? roundP(notional / filled) : null;
  const mid = topOfBook(book).mid;
  const impact =
    average === null || mid === null
      ? null
      : roundP(side === "buy" ? average - mid : mid - average);
  return {
    side,
    requestedContracts: sizeContracts,
    filledContracts: filled,
    unfilledContracts: left,
    availableContracts: roundP(levels.reduce((a, l) => a + l.sizeContracts, 0)),
    complete: left === 0,
    notionalUsd: notional,
    averagePrice: average,
    worstPrice: fills.at(-1)?.price ?? null,
    mid,
    impactVsMid: impact,
    fills,
  };
}
