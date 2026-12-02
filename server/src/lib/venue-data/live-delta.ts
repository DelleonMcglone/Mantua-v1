/**
 * Task 012 (D-164) — level deltas and venue top checks against a live
 * book. Polymarket sends no sequence numbers, so a gap is inferred: a
 * delta that crosses the book, or the venue's best bid/ask echoed on the
 * change itself that disagrees with the local book, means the local book
 * missed something. A separate `best_bid_ask` message is not a check: the
 * venue sends it before the change it reflects. The delta is then not applied
 * and the book enters resync. The venue echoes an empty side as bid 0 or
 * ask 1.
 */

import type { VenueEvent } from "./adapter.ts";
import { applyLevel, sameTop, topOfBook } from "./book.ts";
import type { BookSnapshot, TopOfBook } from "./model.ts";
import { ignore, resync, type LiveBook, type StepResult } from "./live-state.ts";
import { level } from "./units.ts";

const echoMatches = (top: TopOfBook, bid: number | null, ask: number | null): boolean =>
  (bid === null || (bid === 0 ? top.bestBid === null : top.bestBid === bid)) &&
  (ask === null || (ask === 1 ? top.bestAsk === null : top.bestAsk === ask));

/**
 * Install a book and report a top-of-book change, if any.
 * @param s the state
 * @param snapshot the new book
 * @param venueTs the venue time of the message that produced it
 * @param at our receive time
 */
export function withBook(
  s: LiveBook,
  snapshot: BookSnapshot,
  venueTs: number,
  at: number,
): StepResult {
  const top = topOfBook(snapshot.book);
  const changed = !sameTop(s.top, top);
  return {
    state: { ...s, snapshot, top, lastVenueTs: venueTs, heardAt: at },
    outputs: changed
      ? [{ type: "top", contractId: s.contractId, top, venueTs, receivedAt: at }]
      : [],
  };
}

type Delta = Extract<VenueEvent, { type: "level" | "top" }>;

/**
 * Apply a level change or check a venue top.
 * @param s the state, with a book and not in resync
 * @param book the current book
 * @param e the event
 */
export function applyDelta(s: LiveBook, book: BookSnapshot, e: Delta): StepResult {
  if (e.type === "top") {
    // The venue sends `best_bid_ask` ahead of the `price_change` it reflects,
    // in the same frame (recorded 2026-11-21), so it cannot be a gap check:
    // it only confirms the book is alive.
    return { state: { ...s, heardAt: e.receivedAt }, outputs: [] };
  }
  const lvl = level(e.native, String(e.sizeContracts));
  if (lvl === null) return ignore(s, "invalid_level");
  const next = applyLevel(book.book, e.side, lvl);
  const nextTop = topOfBook(next);
  if (nextTop.bestBid !== null && nextTop.bestAsk !== null && nextTop.bestBid >= nextTop.bestAsk) {
    return resync(s, "crossed_after_delta");
  }
  if (!echoMatches(nextTop, e.expectBestBid, e.expectBestAsk)) return resync(s, "best_mismatch");
  return withBook(
    s,
    { ...book, book: next, venueTs: e.venueTs, receivedAt: e.receivedAt },
    e.venueTs,
    e.receivedAt,
  );
}
