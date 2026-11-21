/**
 * Task 012 (D-164) — level deltas and venue top checks against a live
 * book. Polymarket sends no sequence numbers, so a gap is inferred: a
 * delta that crosses the book, or a venue best bid/ask (echoed on a
 * change, or sent as a top check) that disagrees with the local book,
 * means the local book missed something. The delta is then not applied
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
 * @param book the current book and its top
 * @param e the event
 */
export function applyDelta(s: LiveBook, book: BookSnapshot, top: TopOfBook, e: Delta): StepResult {
  if (e.type === "top") {
    return echoMatches(top, e.bestBid, e.bestAsk)
      ? { state: { ...s, heardAt: e.receivedAt }, outputs: [] }
      : resync(s, "best_mismatch");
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
