/**
 * Task 012 (D-164) — order-book maintenance, pure and immutable. A book is
 * kept best-first on both sides; a level change carries the level's new
 * aggregate size (0 removes it), which is how Polymarket's `price_change`
 * and most venues' deltas are defined.
 */

import type { BookLevel, OrderBook, TopOfBook } from "./model.ts";
import { roundP } from "./units.ts";

const byBidDesc = (a: BookLevel, b: BookLevel): number => b.price.prob - a.price.prob;
const byAskAsc = (a: BookLevel, b: BookLevel): number => a.price.prob - b.price.prob;

/**
 * A book from levels in any order.
 * @param bids bid levels, any order; zero-size levels are dropped
 * @param asks ask levels, any order; zero-size levels are dropped
 * @returns bids highest first, asks lowest first
 */
export function makeBook(bids: readonly BookLevel[], asks: readonly BookLevel[]): OrderBook {
  return {
    bids: bids.filter((l) => l.sizeContracts > 0).sort(byBidDesc),
    asks: asks.filter((l) => l.sizeContracts > 0).sort(byAskAsc),
  };
}

/**
 * Best bid, best ask, mid and spread.
 * @param book a book from `makeBook` or `applyLevel`
 * @returns the top; mid and spread are null unless both sides have a level
 */
export function topOfBook(book: OrderBook): TopOfBook {
  const bid = book.bids.at(0);
  const ask = book.asks.at(0);
  const both = bid !== undefined && ask !== undefined;
  return {
    bestBid: bid?.price.prob ?? null,
    bestAsk: ask?.price.prob ?? null,
    mid: both ? roundP((bid.price.prob + ask.price.prob) / 2) : null,
    spread: both ? roundP(ask.price.prob - bid.price.prob) : null,
    bidSizeContracts: bid?.sizeContracts ?? null,
    askSizeContracts: ask?.sizeContracts ?? null,
  };
}

/**
 * Set one level's aggregate size.
 * @param book the current book (not mutated)
 * @param side which side the level is on
 * @param lvl the level with its new aggregate size; size 0 removes it
 * @returns the new book
 */
export function applyLevel(book: OrderBook, side: "bid" | "ask", lvl: BookLevel): OrderBook {
  const current = side === "bid" ? book.bids : book.asks;
  const rest = current.filter((l) => l.price.prob !== lvl.price.prob);
  const next = lvl.sizeContracts > 0 ? [...rest, lvl] : rest;
  return side === "bid"
    ? { bids: [...next].sort(byBidDesc), asks: book.asks }
    : { bids: book.bids, asks: [...next].sort(byAskAsc) };
}

/**
 * Same top of book? Used to record only top-of-book changes.
 * @param a previous top, or null when there was none
 * @param b current top
 */
export function sameTop(a: TopOfBook | null, b: TopOfBook): boolean {
  return (
    a !== null &&
    a.bestBid === b.bestBid &&
    a.bestAsk === b.bestAsk &&
    a.bidSizeContracts === b.bidSizeContracts &&
    a.askSizeContracts === b.askSizeContracts
  );
}
