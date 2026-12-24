/**
 * Reading a venue's record feed. One record that cannot be read (a time that
 * is not a number, a field left out) must not stop the ones after it, and
 * must not be forgotten either:
 *  - it is reported, on every read, until it can be read;
 *  - the feed position stays before it, so it is read again each time (a
 *    record with no place of its own: see `FeedRead.cursor`). A
 *    record after it is then delivered again and is known by its fill id. If
 *    it never becomes readable, every read starts there and grows with the feed;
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
  /** New fills, checked and copied, by their place in the feed. */
  readonly fills: readonly VenueFill[];
  /** Records the venue delivered more than once. */
  readonly repeats: number;
  readonly unreadable: readonly UnreadableRecord[];
  /**
   * Where the next read starts: before every record of this read that could
   * not be read, in whatever order they came, when the record says its place.
   * One that says none is taken to lie where it was delivered, if the others
   * came in order; if it was in fact delivered late (1, 3, then an unplaced 2)
   * nothing shows it, the position passes it, and it is reported on that read
   * only. It never goes back.
   */
  readonly cursor: number;
  /** The last record looked at: one read again only because of the position is not a repeat. */
  readonly readTo: number;
}

/** A record whose place in the feed is known, and what it holds or why it could not be read. */
interface Placed {
  readonly seq: number;
  readonly key: string | null;
  readonly what: { readonly fill: unknown } | { readonly ack: string } | { readonly bad: string };
}

const why = (e: unknown): string => (e instanceof Error ? e.message : "it could not be read");

/**
 * @param events what the venue returned after `cursor`, in any order: they are taken by their place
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
  const placed: Placed[] = [];
  /** The last place delivered before the first record that has none; null when every record has one. */
  let lost: number | null = null;
  let inOrder = true;
  let before = cursor;
  for (const given of events) {
    let key: string | null = null;
    let seq: number | null = null;
    try {
      const e = given as { seq?: unknown; type?: unknown; fill?: unknown; venueOrderId?: unknown };
      const at = e.seq;
      const type = e.type;
      const fill = type === "fill" ? (e.fill as Partial<Record<keyof VenueFill, unknown>>) : null;
      if (typeof at === "number" && Number.isSafeInteger(at) && at >= 0) seq = at;
      if (fill) {
        const named = fill.clientOrderId;
        if (typeof named === "string") key = named;
      }
      if (seq === null) throw new Error("its place in the feed is not a whole number");
      const id = type === "ack" ? e.venueOrderId : null;
      if (fill) placed.push({ seq, key, what: { fill } });
      else if (typeof id === "string") placed.push({ seq, key, what: { ack: id } });
      else throw new Error("it is neither a fill nor an acknowledgement");
    } catch (e) {
      if (seq !== null) placed.push({ seq, key, what: { bad: why(e) } });
      else {
        unreadable.push({ key, detail: why(e) });
        lost ??= before;
      }
    }
    if (seq !== null) {
      if (seq < before) inOrder = false;
      before = Math.max(before, seq);
    }
  }
  placed.sort((a, b) => a.seq - b.seq);

  const ids = new Set(known);
  const acks = new Set<string>();
  let repeats = 0;
  let last = readTo;
  let firstBad = Infinity;
  for (const { seq, key, what } of placed) {
    const again = seq <= readTo;
    try {
      if ("bad" in what) throw new Error(what.bad);
      if ("ack" in what) {
        if (acks.has(what.ack) && !again) repeats += 1;
        acks.add(what.ack);
      } else {
        const id = (what.fill as { fillId?: unknown }).fillId;
        if (typeof id === "string" && ids.has(id)) {
          if (!again) repeats += 1;
        } else {
          const f = copyFill(what.fill);
          ids.add(f.fillId);
          fills.push(f);
        }
      }
      last = Math.max(last, seq);
    } catch (e) {
      firstBad = Math.min(firstBad, seq);
      unreadable.push({ key, detail: why(e) });
    }
  }
  // A record with no place lies after the ones delivered before it, if the rest came in order. If
  // they did not, it can be anywhere, and the position stays where it was.
  const limit = lost === null ? Infinity : inOrder ? lost : cursor;
  const next = placed.reduce(
    (a, { seq }) => (seq < firstBad && seq <= limit ? Math.max(a, seq) : a),
    cursor,
  );
  return { fills, repeats, unreadable, cursor: next, readTo: last };
}
