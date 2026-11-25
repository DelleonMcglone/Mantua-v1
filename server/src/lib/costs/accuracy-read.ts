/**
 * Task 016 — the stored books behind the cost-accuracy report: every
 * contract's book snapshots on a venue over a window (Task 012's
 * `venue_book_snapshots`, quarantined rows excluded), oldest first.
 * Read-only.
 *
 * Bounded (2026-11-24): a week of the venue's full-depth books held at
 * once ran the assistant's scenario tool out of memory. The rows are
 * measured a batch of contracts at a time, in the order one read gave
 * them (contract id, then time), and each batch's books are dropped once
 * measured: the same rows, in the same order, with one batch in memory.
 */

import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { accuracyRows, type AccuracyRow, type StoredBook } from "./accuracy.ts";

/** Contracts whose books are held in memory at once. */
export const BOOK_BATCH = 8;

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

const inWindow = (venue: string, from: number, to: number) => {
  const b = venueBookSnapshots;
  return and(
    eq(b.venue, venue),
    gte(b.receivedAt, new Date(from)),
    lte(b.receivedAt, new Date(to)),
    isNull(b.quarantinedAt),
  );
};

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param from unix ms
 * @param to unix ms
 * @returns the contracts with a stored book in the window, in contract-id order
 */
export async function contractsWithBooks(
  db: DB,
  venue: string,
  from: number,
  to: number,
): Promise<string[]> {
  const b = venueBookSnapshots;
  const rows = await db
    .selectDistinct({ c: b.contractId })
    .from(b)
    .where(inWindow(venue, from, to))
    .orderBy(asc(b.contractId));
  return rows.map((r) => r.c);
}

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param from unix ms
 * @param to unix ms
 * @param contractIds only these contracts (all of the venue's when omitted)
 * @returns one ascending series of stored books per contract, in contract-id order
 */
export async function storedBooks(
  db: DB,
  venue: string,
  from: number,
  to: number,
  contractIds?: readonly string[],
): Promise<StoredBook[][]> {
  const b = venueBookSnapshots;
  const where = contractIds
    ? and(inWindow(venue, from, to), inArray(b.contractId, [...contractIds]))
    : inWindow(venue, from, to);
  const rows = await db
    .select({ c: b.contractId, t: b.receivedAt, bids: b.bids, asks: b.asks })
    .from(b)
    .where(where)
    .orderBy(asc(b.contractId), asc(b.receivedAt));
  const by = new Map<string, StoredBook[]>();
  for (const r of rows) {
    const list = by.get(r.c) ?? [];
    list.push({
      t: r.t.getTime(),
      book: makeBook(levels(r.bids as [string, string][]), levels(r.asks as [string, string][])),
    });
    by.set(r.c, list);
  }
  return [...by.values()];
}

/**
 * Task 016's accuracy rows over the venue's stored books, a batch of
 * contracts at a time: what `accuracyRows(venue, await storedBooks(…), …)`
 * returns, without holding the whole window's books.
 * @param db the Drizzle client
 * @param venue the venue
 * @param from unix ms
 * @param to unix ms
 * @param horizonMs decision to fill
 * @param delay the predicted delay per liquidity level
 * @param sizes order sizes (Task 016's when omitted)
 * @param batch contracts per read
 */
export async function storedAccuracyRows(
  db: DB,
  venue: string,
  from: number,
  to: number,
  horizonMs: number,
  delay: Parameters<typeof accuracyRows>[3],
  sizes?: readonly number[],
  batch: number = BOOK_BATCH,
): Promise<AccuracyRow[]> {
  const ids = await contractsWithBooks(db, venue, from, to);
  const out: AccuracyRow[] = [];
  for (let i = 0; i < ids.length; i += batch) {
    const series = await storedBooks(db, venue, from, to, ids.slice(i, i + batch));
    for (const row of accuracyRows(venue, series, horizonMs, delay, sizes)) out.push(row);
  }
  return out;
}
