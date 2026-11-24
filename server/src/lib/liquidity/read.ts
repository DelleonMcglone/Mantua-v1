/**
 * Task 017 — the stored evidence behind the liquidity measures, read at or
 * before as_of: sized top-of-book changes and trades (reliability, recent
 * activity) and book snapshots with each contract's kickoff (liquidity
 * over time). Quarantined rows are excluded. Read-only.
 */

import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import {
  venueBookSnapshots,
  venueTopOfBook,
  venueTrades,
} from "../../db/schema/venue-data-books.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import type { StoredBook } from "../costs/accuracy.ts";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import type { SizedTop, Trade } from "./reliability.ts";

export const LOOKBACK_MS = 7 * 86_400_000;
const num = (v: string | null): number | null => (v === null ? null : Number(v));
const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);
/** Rows per contract, order kept. Appends in place: copying the list per row was quadratic. */
const group = <T>(rows: readonly { c: string; v: T }[]): Map<string, T[]> => {
  const by = new Map<string, T[]>();
  for (const r of rows) {
    const list = by.get(r.c);
    if (list) list.push(r.v);
    else by.set(r.c, [r.v]);
  }
  return by;
};

/** Sized top-of-book changes per contract (with the bid, for spreads), ascending. */
export async function sizedTops(db: DB, venue: string, from: number, to: number) {
  const t = venueTopOfBook;
  const rows = await db
    .select({
      c: t.contractId,
      at: t.receivedAt,
      bid: t.bestBid,
      ask: t.bestAsk,
      askSize: t.askSize,
    })
    .from(t)
    .where(
      and(
        eq(t.venue, venue),
        gte(t.receivedAt, new Date(from)),
        lte(t.receivedAt, new Date(to)),
        isNull(t.quarantinedAt),
      ),
    )
    .orderBy(asc(t.contractId), asc(t.receivedAt));
  return group(
    rows.map((r) => ({
      c: r.c,
      v: {
        t: r.at.getTime(),
        bid: num(r.bid),
        ask: num(r.ask),
        askSize: num(r.askSize),
      } satisfies SizedTop & { bid: number | null },
    })),
  );
}

/** Trades per contract, ascending. */
export async function tradesOf(
  db: DB,
  venue: string,
  from: number,
  to: number,
): Promise<Map<string, Trade[]>> {
  const t = venueTrades;
  const rows = await db
    .select({ c: t.contractId, at: t.receivedAt, price: t.price, size: t.size })
    .from(t)
    .where(
      and(
        eq(t.venue, venue),
        gte(t.receivedAt, new Date(from)),
        lte(t.receivedAt, new Date(to)),
        isNull(t.quarantinedAt),
      ),
    )
    .orderBy(asc(t.contractId), asc(t.receivedAt));
  return group(
    rows.map((r) => ({
      c: r.c,
      v: { t: r.at.getTime(), price: Number(r.price), size: Number(r.size ?? 0) },
    })),
  );
}

/** Stored books per contract with the kickoff of the game each is mapped to, ascending. */
export async function booksWithKickoff(db: DB, venue: string, from: number, to: number) {
  const b = venueBookSnapshots;
  const rows = await db
    .select({ c: b.contractId, at: b.receivedAt, bids: b.bids, asks: b.asks })
    .from(b)
    .where(
      and(
        eq(b.venue, venue),
        gte(b.receivedAt, new Date(from)),
        lte(b.receivedAt, new Date(to)),
        isNull(b.quarantinedAt),
      ),
    )
    .orderBy(asc(b.contractId), asc(b.receivedAt));
  const books = group(
    rows.map((r) => ({
      c: r.c,
      v: {
        t: r.at.getTime(),
        book: makeBook(levels(r.bids as [string, string][]), levels(r.asks as [string, string][])),
      } satisfies StoredBook,
    })),
  );
  const ids = [...books.keys()];
  const games = ids.length
    ? await db
        .select({
          c: venueContractMappings.contractId,
          gameId: canonicalGames.gameId,
          kickoff: canonicalGames.kickoffAt,
        })
        .from(venueContractMappings)
        .innerJoin(canonicalGames, eq(canonicalGames.gameId, venueContractMappings.canonicalGameId))
        .where(inArray(venueContractMappings.contractId, ids))
    : [];
  return games.map((g) => ({
    contractId: g.c,
    gameId: g.gameId,
    kickoff: g.kickoff.getTime(),
    books: books.get(g.c) ?? [],
  }));
}
