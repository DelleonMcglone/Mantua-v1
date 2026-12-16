/**
 * Track C2 — what a venue showed at the moment a forecast was formed: best
 * bid and ask, the spread, depth near the top, the taker fee on one
 * contract at the ask, and how old the book was.
 *
 * Venue books are already stored with their times (migration 0042,
 * `venue_book_snapshots`), so the quote at a forecast's time is rebuilt
 * point in time from the last book received at or before it, instead of
 * a second write at forecast time. A book older than `maxAgeMs` is
 * reported as stale and not used as a quote. Pure.
 */

import type { FeeParams } from "../costs/schedule.ts";
import { fillFee } from "../costs/fees.ts";
import { topOfBook } from "./book.ts";
import { lastAtOrBefore } from "./by-time.ts";
import type { OrderBook } from "./model.ts";

/** Depth is counted within these distances of the best price (probability units: 1¢ = 0.01). */
export const DEPTH_BANDS = [0.01, 0.02, 0.05] as const;
/** A book older than this at forecast time is stale (venue books refresh on change, so long gaps happen). */
export const QUOTE_MAX_AGE_MS = 15 * 60_000;

export interface StoredBook {
  /** When the book was received (ms); the series is ascending by it. */
  t: number;
  book: OrderBook;
}

export interface QuoteAt {
  bookAt: number;
  ageMs: number;
  bestBid: number | null;
  bestAsk: number | null;
  mid: number | null;
  spread: number | null;
  /** Contracts within each band of the best price, per side. */
  depth: { band: number; bid: number; ask: number }[];
  /** The taker fee in USD on one contract bought at the ask; null with no ask or no schedule. */
  takerFeeAtAsk: number | null;
}

export type QuoteResult =
  | { status: "ok"; quote: QuoteAt }
  | { status: "no_book" }
  | { status: "stale"; ageMs: number };

const sum = (xs: readonly number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 1e4) / 1e4;

/** Depth and top of book for one book. */
export function quoteOf(book: OrderBook, fee: FeeParams | null): Omit<QuoteAt, "bookAt" | "ageMs"> {
  const top = topOfBook(book);
  const { bestBid, bestAsk } = top;
  const depth = DEPTH_BANDS.map((band) => ({
    band,
    bid:
      bestBid === null
        ? 0
        : sum(
            book.bids
              .filter((l) => l.price.prob >= bestBid - band - 1e-9)
              .map((l) => l.sizeContracts),
          ),
    ask:
      bestAsk === null
        ? 0
        : sum(
            book.asks
              .filter((l) => l.price.prob <= bestAsk + band + 1e-9)
              .map((l) => l.sizeContracts),
          ),
  }));
  return {
    bestBid: top.bestBid,
    bestAsk: top.bestAsk,
    mid: top.mid,
    spread: top.spread,
    depth,
    takerFeeAtAsk: fee && top.bestAsk !== null ? fillFee(fee, 1, top.bestAsk, "taker") : null,
  };
}

/**
 * @param books one contract's stored books, ascending by `t`
 * @param at the forecast's time (ms)
 * @param fee the fee schedule in force at `at`, or null when none is known
 */
export function quoteAt(
  books: readonly StoredBook[],
  at: number,
  fee: FeeParams | null,
  maxAgeMs = QUOTE_MAX_AGE_MS,
): QuoteResult {
  const b = lastAtOrBefore(books, at);
  if (!b) return { status: "no_book" };
  const ageMs = at - b.t;
  if (ageMs > maxAgeMs) return { status: "stale", ageMs };
  return { status: "ok", quote: { bookAt: b.t, ageMs, ...quoteOf(b.book, fee) } };
}
