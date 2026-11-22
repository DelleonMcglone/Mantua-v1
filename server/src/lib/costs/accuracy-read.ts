/**
 * Task 016 — the stored books behind the cost-accuracy report: every
 * contract's book snapshots on a venue over a window (Task 012's
 * `venue_book_snapshots`, quarantined rows excluded), oldest first.
 * Read-only.
 */

import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import type { StoredBook } from "./accuracy.ts";

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param from unix ms
 * @param to unix ms
 * @returns one ascending series of stored books per contract
 */
export async function storedBooks(
  db: DB,
  venue: string,
  from: number,
  to: number,
): Promise<StoredBook[][]> {
  const rows = await db
    .select({
      c: venueBookSnapshots.contractId,
      t: venueBookSnapshots.receivedAt,
      bids: venueBookSnapshots.bids,
      asks: venueBookSnapshots.asks,
    })
    .from(venueBookSnapshots)
    .where(
      and(
        eq(venueBookSnapshots.venue, venue),
        gte(venueBookSnapshots.receivedAt, new Date(from)),
        lte(venueBookSnapshots.receivedAt, new Date(to)),
        isNull(venueBookSnapshots.quarantinedAt),
      ),
    )
    .orderBy(asc(venueBookSnapshots.contractId), asc(venueBookSnapshots.receivedAt));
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
