/**
 * Task 012 (D-164) — the coverage report's reads for one venue and one UTC
 * day: games kicking off in the next seven days from the day's start, the
 * venue's current mappings, and the day's tops, trades, stored winner
 * books, heartbeats and incidents. Quarantined rows are never read.
 */

import { and, eq, gte, isNull, lt } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import {
  venueBookSnapshots,
  venueTopOfBook,
  venueTrades,
} from "../../db/schema/venue-data-books.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";
import { venueFeedHeartbeats, venueFeedIncidents } from "../../db/schema/venue-data-feed.ts";
import { makeBook, topOfBook } from "./book.ts";
import { coverageReport, type CoverageReport } from "./coverage.ts";
import { depthWithin } from "./cross-venue.ts";
import type { BookLevel } from "./model.ts";
import { DEPTH_BAND } from "./read-cross-venue.ts";
import { n } from "./read-rows.ts";
import { scheduleGames } from "./store-mappings.ts";
import { level } from "./units.ts";

const DAY = 86_400_000;
const levels = (rows: unknown): BookLevel[] =>
  (rows as [string, string][])
    .map(([p, s]) => level(p, s))
    .filter((l): l is BookLevel => l !== null);

/**
 * The coverage report for a day.
 * @param db the Drizzle client
 * @param venue the venue id
 * @param dayStart the UTC day's start, unix ms
 */
export async function buildCoverage(
  db: DB,
  venue: string,
  dayStart: number,
): Promise<CoverageReport> {
  const from = new Date(dayStart);
  const to = new Date(dayStart + DAY);
  const inDay = (c: AnyPgColumn) => and(gte(c, from), lt(c, to));
  const games = await scheduleGames(db, { from: dayStart, to: dayStart + 7 * DAY });
  const mappings = await db
    .select({
      venue: venueContractMappings.venue,
      contractId: venueContractMappings.contractId,
      marketId: venueContracts.marketId,
      canonicalGameId: venueContractMappings.canonicalGameId,
      status: venueContractMappings.status,
      marketKind: venueContracts.marketKind,
    })
    .from(venueContractMappings)
    .innerJoin(
      venueContracts,
      and(
        eq(venueContracts.venue, venueContractMappings.venue),
        eq(venueContracts.contractId, venueContractMappings.contractId),
      ),
    )
    .where(eq(venueContractMappings.venue, venue));
  const winners = new Set(
    mappings.filter((m) => m.marketKind === "moneyline").map((m) => m.contractId),
  );
  const tops = await db
    .select()
    .from(venueTopOfBook)
    .where(
      and(
        eq(venueTopOfBook.venue, venue),
        inDay(venueTopOfBook.receivedAt),
        isNull(venueTopOfBook.quarantinedAt),
      ),
    );
  const trades = await db
    .select()
    .from(venueTrades)
    .where(
      and(
        eq(venueTrades.venue, venue),
        inDay(venueTrades.receivedAt),
        isNull(venueTrades.quarantinedAt),
      ),
    );
  const books = await db
    .select()
    .from(venueBookSnapshots)
    .where(
      and(
        eq(venueBookSnapshots.venue, venue),
        inDay(venueBookSnapshots.receivedAt),
        isNull(venueBookSnapshots.quarantinedAt),
      ),
    );
  const depths = books
    .filter((b) => winners.has(b.contractId))
    .flatMap((b) => {
      const book = makeBook(levels(b.bids), levels(b.asks));
      const mid = topOfBook(book).mid;
      return mid === null ? [] : [depthWithin(book, mid, DEPTH_BAND)];
    });
  const heartbeats = await db
    .select()
    .from(venueFeedHeartbeats)
    .where(and(eq(venueFeedHeartbeats.venue, venue), inDay(venueFeedHeartbeats.at)));
  const incidents = await db
    .select()
    .from(venueFeedIncidents)
    .where(and(eq(venueFeedIncidents.venue, venue), inDay(venueFeedIncidents.at)));
  return coverageReport({
    venue,
    day: { from: dayStart, to: dayStart + DAY },
    games,
    mappings,
    tops: tops.map((t) => ({
      contractId: t.contractId,
      bestBid: n(t.bestBid),
      bestAsk: n(t.bestAsk),
      receivedAt: t.receivedAt.getTime(),
    })),
    trades: trades.map((t) => ({ contractId: t.contractId, receivedAt: t.receivedAt.getTime() })),
    depths,
    heartbeats: heartbeats.map((h) => ({ at: h.at.getTime(), connected: h.connected })),
    incidents,
  });
}
