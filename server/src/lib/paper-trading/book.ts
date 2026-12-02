/**
 * Task 027 — a stored order book in exact millionths, and the paper
 * walk of it: level by level from the best price, each level reduced by
 * the depth earlier paper fills took (own impact), stopping at the limit
 * price when there is one. Pure.
 */

import { micro, ZERO, type Micro } from "../pnl/dec.ts";
import { availableAt, type Impact } from "./impact.ts";

export interface ExactLevel {
  price: Micro;
  size: Micro;
}
/** Bids best (highest) first, asks best (lowest) first. */
export interface ExactBook {
  bids: ExactLevel[];
  asks: ExactLevel[];
}

const parse = (rows: readonly [string, string][]): ExactLevel[] =>
  rows.flatMap(([p, s]) => {
    try {
      const [price, size] = [micro(p), micro(s)];
      return price > 0n && size > 0n ? [{ price, size }] : [];
    } catch {
      return [];
    }
  });

/**
 * @param bids `[[nativePrice, nativeSize], …]` as Task 012 stores them
 * @param asks the same
 */
export function exactBook(
  bids: readonly [string, string][],
  asks: readonly [string, string][],
): ExactBook {
  return {
    bids: parse(bids).sort((a, b) => (b.price > a.price ? 1 : b.price < a.price ? -1 : 0)),
    asks: parse(asks).sort((a, b) => (a.price > b.price ? 1 : a.price < b.price ? -1 : 0)),
  };
}

export const bestBid = (b: ExactBook): Micro | null => b.bids[0]?.price ?? null;
export const bestAsk = (b: ExactBook): Micro | null => b.asks[0]?.price ?? null;

export interface Take {
  price: Micro;
  quantity: Micro;
}

/**
 * Walk the side a paper order takes.
 * @param book the book at the moment the order meets it
 * @param side buy takes asks, sell takes bids
 * @param quantity contracts wanted
 * @param limit the worst price accepted; null for a market order
 * @param impact own impact so far
 * @param contractId the contract
 * @param t when the order meets the book
 * @returns the levels taken, best first; less than wanted when depth or the limit runs out
 */
export function walk(
  book: ExactBook,
  side: "buy" | "sell",
  quantity: Micro,
  limit: Micro | null,
  impact: Impact,
  contractId: string,
  t: number,
): Take[] {
  const levels = side === "buy" ? book.asks : book.bids;
  const bookSide = side === "buy" ? "ask" : "bid";
  const out: Take[] = [];
  let left = quantity;
  for (const l of levels) {
    if (left <= ZERO) break;
    if (limit !== null && (side === "buy" ? l.price > limit : l.price < limit)) break;
    const free = availableAt(impact, contractId, bookSide, l.price, l.size, t);
    if (free <= ZERO) continue;
    const q = free < left ? free : left;
    out.push({ price: l.price, quantity: q });
    left -= q;
  }
  return out;
}

/** Contracts a walk took in all. */
export const takenQuantity = (ts: readonly Take[]): Micro =>
  ts.reduce((a, x) => a + x.quantity, ZERO);
