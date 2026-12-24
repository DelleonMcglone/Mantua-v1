/**
 * Task 017 — the stored evidence behind the liquidity measures, read at or
 * before as_of: sized top-of-book changes and trades (reliability, recent
 * activity) and book snapshots with each contract's kickoff (liquidity
 * over time). Quarantined rows are excluded. Read-only.
 */

import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueTopOfBook, venueTrades } from "../../db/schema/venue-data-books.ts";
import { venueContractMappings } from "../../db/schema/venue-data-contracts.ts";
import type { StoredBook } from "../costs/accuracy.ts";
import { contractsWithBooks, storedBooks } from "../costs/accuracy-read.ts";
import { getConsensus } from "../odds/read.ts";
import type { LiquidityObs } from "./over-time.ts";
import { bookProfile } from "./profile.ts";
import type { SizedTop, Trade } from "./reliability.ts";

export const LOOKBACK_MS = 7 * 86_400_000;
const num = (v: string | null): number | null => (v === null ? null : Number(v));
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

/** Sized top-of-book changes per contract (with the bid, for spreads), ascending; of the named contracts only, when given. */
export async function sizedTops(
  db: DB,
  venue: string,
  from: number,
  to: number,
  contractIds?: readonly string[],
) {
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
        contractIds ? inArray(t.contractId, [...contractIds]) : undefined,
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

/** Trades per contract, ascending; of the named contracts only, when given. */
export async function tradesOf(
  db: DB,
  venue: string,
  from: number,
  to: number,
  contractIds?: readonly string[],
): Promise<Map<string, Trade[]>> {
  const t = venueTrades;
  const rows = await db
    .select({ c: t.contractId, at: t.receivedAt, price: t.price, size: t.size })
    .from(t)
    .where(
      and(
        eq(t.venue, venue),
        contractIds ? inArray(t.contractId, [...contractIds]) : undefined,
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

/** One contract's stored books (ascending) with the game it is mapped to. */
export interface BookSeries {
  contractId: string;
  gameId: string;
  kickoff: number;
  books: StoredBook[];
}

/**
 * Visit each mapped contract's stored books, one contract in memory at a time.
 *
 * Bounded (2026-12-24): a week of the venue's full-depth books held at once ran
 * the hourly trade-calls and theses jobs out of memory. `visit` must keep only
 * what it measures, never the books. Contracts without a game are not read.
 * @param from unix ms
 * @param to unix ms
 */
export async function forEachBookSeries(
  db: DB,
  venue: string,
  from: number,
  to: number,
  visit: (s: BookSeries) => void,
): Promise<void> {
  const ids = await contractsWithBooks(db, venue, from, to);
  if (ids.length === 0) return;
  const games = await db
    .select({
      c: venueContractMappings.contractId,
      gameId: canonicalGames.gameId,
      kickoff: canonicalGames.kickoffAt,
    })
    .from(venueContractMappings)
    .innerJoin(canonicalGames, eq(canonicalGames.gameId, venueContractMappings.canonicalGameId))
    .where(inArray(venueContractMappings.contractId, ids))
    .orderBy(asc(venueContractMappings.contractId));
  for (const g of games) {
    const books = (await storedBooks(db, venue, from, to, [g.c])).at(0) ?? [];
    visit({ contractId: g.c, gameId: g.gameId, kickoff: g.kickoff.getTime(), books });
  }
}

/**
 * The spread and near-mid ask depth of every stored book in the window, each
 * with its game's consensus now.
 * @param now unix ms: the window's end, and the consensus time
 * @param also sees each contract's books while they are in memory
 */
export async function liquidityObs(
  db: DB,
  venue: string,
  from: number,
  now: number,
  also?: (s: BookSeries) => void,
): Promise<LiquidityObs[]> {
  const measured: { gameId: string; obs: LiquidityObs }[] = [];
  await forEachBookSeries(db, venue, from, now, (s) => {
    for (const b of s.books) {
      const p = bookProfile(b.book);
      measured.push({
        gameId: s.gameId,
        obs: {
          venue,
          contractId: s.contractId,
          t: b.t,
          kickoff: s.kickoff,
          spread: p.spread,
          depth2c: p.ask.bands.find((x) => x.band === 0.02)?.contracts ?? 0,
          consensus: null,
        },
      });
    }
    also?.(s);
  });
  const consensus = new Map<string, number | null>();
  for (const g of new Set(measured.map((m) => m.gameId)))
    consensus.set(g, Number((await getConsensus(db, g, new Date(now)))?.homeProb ?? NaN) || null);
  return measured.map((m) => {
    m.obs.consensus = consensus.get(m.gameId) ?? null;
    return m.obs;
  });
}
