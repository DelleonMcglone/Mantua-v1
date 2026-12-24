/**
 * Reading a venue's record feed. One record that cannot be read (a time that
 * is not a number, a field left out) must not stop the ones after it, and
 * must not be forgotten either:
 *  - it is reported, on every read, until it can be read;
 *  - the feed position stays before it, so it is read again each time. A
 *    record after it is then delivered again and is known by its fill id;
 *  - nothing is taken from it. Its order's fill stays unrecorded, so the
 *    executor goes on counting that quantity at the order's limit price.
 * Pure.
 */

import { copyFill } from "./order-log.ts";
import type { VenueFill } from "./types.ts";

export interface UnreadableRecord {
  /** The order the record names, when that much can be read. */
  readonly key: string | null;
  readonly detail: string;
}

export interface FeedRead {
  /** New fills, checked and copied, in the feed's order. */
  readonly fills: readonly VenueFill[];
  /** Records the venue delivered more than once. */
  readonly repeats: number;
  readonly unreadable: readonly UnreadableRecord[];
  /** Where the next read starts: never past a record that could not be read. */
  readonly cursor: number;
  /** The last record looked at: one read again only because of the position is not a repeat. */
  readonly readTo: number;
}

/**
 * @param events what the venue returned after `cursor`, oldest first
 * @param cursor the feed position the read started from
 * @param readTo the last record looked at before this read
 * @param known the fill ids already recorded
 */
export function readFeed(
  events: readonly unknown[],
  cursor: number,
  readTo: number,
  known: ReadonlySet<string>,
): FeedRead {
  const fills: VenueFill[] = [];
  const unreadable: UnreadableRecord[] = [];
  const ids = new Set(known);
  const acks = new Set<string>();
  let repeats = 0;
  let next = cursor;
  let last = readTo;
  for (const given of events) {
    let key: string | null = null;
    try {
      const e = given as { seq?: unknown; type?: unknown; fill?: unknown; venueOrderId?: unknown };
      const { seq, type } = e;
      const fill = type === "fill" ? (e.fill as Partial<Record<keyof VenueFill, unknown>>) : null;
      if (fill) {
        const named = fill.clientOrderId;
        if (typeof named === "string") key = named;
      }
      if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0)
        throw new Error("its place in the feed is not a whole number");
      const again = seq <= readTo;
      if (fill) {
        const id = fill.fillId;
        if (typeof id === "string" && ids.has(id)) {
          if (!again) repeats += 1;
        } else {
          const f = copyFill(fill);
          ids.add(f.fillId);
          fills.push(f);
        }
      } else if (type === "ack" && typeof e.venueOrderId === "string") {
        if (acks.has(e.venueOrderId) && !again) repeats += 1;
        acks.add(e.venueOrderId);
      } else throw new Error("it is neither a fill nor an acknowledgement");
      last = Math.max(last, seq);
      if (unreadable.length === 0) next = Math.max(next, seq);
    } catch (e) {
      unreadable.push({ key, detail: e instanceof Error ? e.message : "it could not be read" });
    }
  }
  return { fills, repeats, unreadable, cursor: next, readTo: last };
}
