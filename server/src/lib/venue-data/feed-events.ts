/**
 * Task 012 (D-164) — what the feed records for one event: run it through
 * the contract's live book, then turn the outputs into writes.
 *
 * Storage policy (kept small for the Neon quota): every top-of-book change
 * and every trade is a row; a full book is stored when it is the first,
 * when it ends a resync, or when its hash changed and five minutes have
 * passed since the last stored book for that contract. The venue-gap
 * recorder shortens the five minutes to one (`snapshotMinIntervalMs`): its
 * test walks stored books no older than 60 s.
 */

import type { VenueEvent } from "./adapter.ts";
import { emptyLive, step, type LiveBook } from "./live-book.ts";
import type { VenueId } from "./model.ts";
import type { FeedSink, Incident } from "./sink.ts";

export const SNAPSHOT_MIN_INTERVAL_MS = 5 * 60_000;

export interface FeedBooks {
  venue: VenueId;
  /** Least time between two stored full books of one contract (default `SNAPSHOT_MIN_INTERVAL_MS`). */
  snapshotMinIntervalMs?: number;
  books: Map<string, LiveBook>;
  stored: Map<string, { at: number; hash: string | null }>;
  write: (fn: (sink: FeedSink) => Promise<void>) => void;
}

const incident = (
  at: number,
  kind: Incident["kind"],
  contractId: string,
  detail: string,
): Incident => ({
  at,
  kind,
  contractId,
  detail,
});

/**
 * Apply one event and queue its writes.
 * @param f the feed's books, last-stored index and write queue
 * @param e the event
 * @param source where a book event came from
 */
export function recordEvent(f: FeedBooks, e: VenueEvent, source: "rest" | "stream"): void {
  const id = e.type === "book" ? e.snapshot.contractId : e.contractId;
  const before = f.books.get(id);
  if (!before) return; // not a followed contract
  const r = step(before, e);
  f.books.set(id, r.state);
  if (e.type === "book" && r.state.snapshot === e.snapshot) {
    const last = f.stored.get(id);
    const s = e.snapshot;
    const ended = before.resync !== null || before.snapshot === null;
    if (
      ended ||
      !last ||
      (s.hash !== last.hash &&
        s.receivedAt - last.at >= (f.snapshotMinIntervalMs ?? SNAPSHOT_MIN_INTERVAL_MS))
    ) {
      f.stored.set(id, { at: s.receivedAt, hash: s.hash });
      f.write((sink) => sink.book(s, source));
    }
  }
  if (e.type === "settled") {
    f.write((sink) =>
      sink.statuses(f.venue, [
        { contractId: id, status: "settled", result: e.result, at: e.receivedAt },
      ]),
    );
  }
  for (const o of r.outputs) {
    if (o.type === "top") f.write((sink) => sink.top(f.venue, id, o.top, o.venueTs, o.receivedAt));
    else if (o.type === "trade") {
      const at = e.type === "trade" ? e.receivedAt : o.trade.at;
      f.write((sink) => sink.trade(f.venue, id, o.trade, at));
    } else if (o.type === "resync") {
      const at = e.type === "book" ? e.snapshot.receivedAt : e.receivedAt;
      f.write((sink) => sink.incident(f.venue, incident(at, "resync", id, o.reason)));
    }
  }
}

/**
 * Start following a contract (idempotent).
 * @param f the feed's books
 * @param contractId the venue contract id
 */
export function follow(f: FeedBooks, contractId: string): void {
  if (!f.books.has(contractId)) f.books.set(contractId, emptyLive(contractId));
}
