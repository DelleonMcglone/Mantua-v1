/**
 * Task 014 — the lookups behind one EV evaluation, each at as_of: the
 * contract bought for a side (NO = the other outcome token of the same
 * market), the canonical game a contract is mapped to, and the last stored
 * book with its freshness (Task 012's staleness rules) and market status.
 */

import { and, eq, ne } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { venueContractMappings, venueContracts } from "../../db/schema/venue-data-contracts.ts";
import { executableView } from "../venue-data/executable-view.ts";
import type { ContractStatus, VenueId } from "../venue-data/model.ts";
import { STALE_MS } from "../venue-data/read.ts";
import {
  latestBook,
  latestHeartbeat,
  latestStatuses,
  latestTops,
  n,
} from "../venue-data/read-rows.ts";
import type { EvInputs } from "./evaluate.ts";

/**
 * The contract a side buys.
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes or no
 * @returns the venue and the contract id bought, or null when unknown
 */
export async function contractBought(db: DB, contractId: string, side: "yes" | "no") {
  const c = (
    await db.select().from(venueContracts).where(eq(venueContracts.contractId, contractId)).limit(1)
  ).at(0);
  if (!c) return null;
  if (side === "yes") return { venue: c.venue as VenueId, bought: c.contractId };
  const other = await db
    .select()
    .from(venueContracts)
    .where(
      and(eq(venueContracts.marketId, c.marketId), ne(venueContracts.contractId, c.contractId)),
    )
    .limit(1);
  const o = other.at(0);
  return o ? { venue: c.venue as VenueId, bought: o.contractId } : null;
}

/**
 * The canonical game a contract is mapped to.
 * @param db the Drizzle client
 * @param contractId the YES contract
 */
export async function mappedGame(db: DB, contractId: string): Promise<EvInputs["game"] | null> {
  const m = (
    await db
      .select()
      .from(venueContractMappings)
      .where(eq(venueContractMappings.contractId, contractId))
      .limit(1)
  ).at(0);
  if (!m?.canonicalGameId) return null;
  const g = (
    await db
      .select()
      .from(canonicalGames)
      .where(eq(canonicalGames.gameId, m.canonicalGameId))
      .limit(1)
  ).at(0);
  if (!g) return null;
  return {
    gameId: g.gameId,
    kickoffMs: g.kickoffAt.getTime(),
    seasonType: g.seasonType === "POST" ? "POST" : "REG",
  };
}

/**
 * The last book at as_of, whether it is fresh, and the market status.
 * @param db the Drizzle client
 * @param venue the venue
 * @param id the contract bought
 * @param asOf unix ms
 */
export async function bookAt(
  db: DB,
  venue: VenueId,
  id: string,
  asOf: number,
): Promise<Pick<EvInputs, "book" | "status">> {
  const at = new Date(asOf);
  const [book, tops, hb, statuses] = await Promise.all([
    latestBook(db, id, at),
    latestTops(db, [id], at),
    latestHeartbeat(db, venue, at),
    latestStatuses(db, [id], at),
  ]);
  const top = tops.at(0);
  const status = (statuses.at(0)?.status ?? null) as ContractStatus | null;
  if (!book) return { book: null, status };
  const rows = {
    venueTs: book.venueTs.getTime(),
    receivedAt: book.receivedAt.getTime(),
    hash: book.hash,
    source: book.source,
    bids: book.bids as [string, string][],
    asks: book.asks as [string, string][],
  };
  const topRow = top
    ? { receivedAt: top.receivedAt.getTime(), bestBid: n(top.bestBid), bestAsk: n(top.bestAsk) }
    : null;
  const fresh = executableView(
    { contractId: id, venue, book: rows, top: topRow, heartbeat: hb },
    "buy",
    1,
    asOf,
    STALE_MS[venue],
  );
  return {
    book: {
      bids: rows.bids,
      asks: rows.asks,
      receivedAt: rows.receivedAt,
      venueTs: rows.venueTs,
      stale: fresh.stale,
      staleReasons: fresh.staleReasons,
    },
    status,
  };
}
