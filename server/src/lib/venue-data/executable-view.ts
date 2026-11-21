/**
 * Task 012 (D-164) — `get_executable_price` from rows selected at or
 * before `as_of`: rebuild the last stored book, walk it, and say whether it
 * can be called current. Pure.
 *
 * Not current (`result: null`, `lastKnown` kept and labelled) when there
 * is no stored book, when the feed's last heartbeat is older than the
 * venue's threshold, or when that heartbeat listed the contract as stale.
 * `book_older_than_top` flags a top-of-book change received after the
 * stored book that differs from it: books are stored at most every five
 * minutes, top changes always. Fees are not applied (`feesApplied: false`);
 * the per-level fills are returned so they can be.
 */

import { makeBook } from "./book.ts";
import { walkBook, type ExecutablePrice, type TakeSide } from "./executable.ts";
import type { BookLevel, VenueId } from "./model.ts";
import { level } from "./units.ts";

export interface ExecutableInputs {
  contractId: string;
  venue: VenueId;
  book: {
    venueTs: number;
    receivedAt: number;
    hash: string | null;
    source: string;
    bids: [string, string][];
    asks: [string, string][];
  } | null;
  top: { receivedAt: number; bestBid: number | null; bestAsk: number | null } | null;
  heartbeat: { at: number; staleContractIds: string[] } | null;
}

export interface ExecutableView {
  contractId: string;
  venue: VenueId;
  asOf: number;
  side: TakeSide;
  sizeContracts: number;
  bookVenueTs: number | null;
  bookReceivedAt: number | null;
  stale: boolean;
  staleReasons: string[];
  flags: string[];
  feesApplied: false;
  result: ExecutablePrice | null;
  lastKnown: ExecutablePrice | null;
}

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/**
 * Assemble the executable price.
 * @param i rows at or before `as_of`
 * @param side buy (take asks) or sell (take bids)
 * @param sizeContracts > 0
 * @param asOf unix ms
 * @param staleMs the venue's staleness threshold
 */
export function executableView(
  i: ExecutableInputs,
  side: TakeSide,
  sizeContracts: number,
  asOf: number,
  staleMs: number,
): ExecutableView {
  const reasons: string[] = [];
  const flags: string[] = [];
  const walk =
    i.book === null
      ? null
      : walkBook(makeBook(levels(i.book.bids), levels(i.book.asks)), side, sizeContracts);
  if (i.book === null) reasons.push("no_book");
  else {
    if (i.heartbeat === null || asOf - i.heartbeat.at > staleMs) reasons.push("feed_not_confirmed");
    else if (i.heartbeat.staleContractIds.includes(i.contractId)) reasons.push("book_stale");
    const top = makeBook(levels(i.book.bids), levels(i.book.asks));
    const differs =
      i.top !== null &&
      (i.top.bestBid !== (top.bids[0]?.price.prob ?? null) ||
        i.top.bestAsk !== (top.asks[0]?.price.prob ?? null));
    if (i.top !== null && i.top.receivedAt > i.book.receivedAt && differs)
      flags.push("book_older_than_top");
  }
  return {
    contractId: i.contractId,
    venue: i.venue,
    asOf,
    side,
    sizeContracts,
    bookVenueTs: i.book?.venueTs ?? null,
    bookReceivedAt: i.book?.receivedAt ?? null,
    stale: reasons.length > 0,
    staleReasons: reasons,
    flags,
    feesApplied: false,
    result: reasons.length > 0 ? null : walk,
    lastKnown: walk,
  };
}
