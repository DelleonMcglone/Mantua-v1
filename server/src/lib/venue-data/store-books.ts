/**
 * Task 012 (D-164) — Postgres writes for books, top-of-book changes,
 * trades, and the feed's heartbeats and incidents. All append-only. A
 * book is stored as `[[nativePrice, size], …]` per side, best first; a
 * repeated (venue, contract, received_at, source) is ignored.
 */

import type { DB } from "../../db/client.ts";
import {
  venueBookSnapshots,
  venueTopOfBook,
  venueTrades,
} from "../../db/schema/venue-data-books.ts";
import { venueFeedHeartbeats, venueFeedIncidents } from "../../db/schema/venue-data-feed.ts";
import type { BookLevel, BookSnapshot, LastTrade, TopOfBook, VenueId } from "./model.ts";
import type { Heartbeat, Incident } from "./sink.ts";
import { TERMS_EFFECTIVE_DATE } from "./terms.ts";

const num = (n: number | null): string | null => (n === null ? null : String(n));
const side = (ls: readonly BookLevel[]): [string, string][] =>
  ls.map((l) => [l.price.native, String(l.sizeContracts)]);

/** Store a full book. */
export async function saveBook(db: DB, s: BookSnapshot, source: "rest" | "stream"): Promise<void> {
  await db
    .insert(venueBookSnapshots)
    .values({
      venue: s.venue,
      contractId: s.contractId,
      marketId: s.marketId,
      venueTs: new Date(s.venueTs),
      receivedAt: new Date(s.receivedAt),
      source,
      hash: s.hash,
      seq: s.seq,
      tickSize: num(s.tickSize),
      bids: side(s.book.bids),
      asks: side(s.book.asks),
      termsEffectiveDate: TERMS_EFFECTIVE_DATE[s.venue],
    })
    .onConflictDoNothing();
}

/** Store a top-of-book change. */
export async function saveTop(
  db: DB,
  venue: VenueId,
  contractId: string,
  t: TopOfBook,
  venueTs: number,
  receivedAt: number,
): Promise<void> {
  await db.insert(venueTopOfBook).values({
    venue,
    contractId,
    venueTs: new Date(venueTs),
    receivedAt: new Date(receivedAt),
    bestBid: num(t.bestBid),
    bestAsk: num(t.bestAsk),
    bidSize: num(t.bidSizeContracts),
    askSize: num(t.askSizeContracts),
    termsEffectiveDate: TERMS_EFFECTIVE_DATE[venue],
  });
}

/** Store a trade. */
export async function saveTrade(
  db: DB,
  venue: VenueId,
  contractId: string,
  t: LastTrade,
  receivedAt: number,
): Promise<void> {
  await db.insert(venueTrades).values({
    venue,
    contractId,
    venueTs: new Date(t.at),
    receivedAt: new Date(receivedAt),
    price: String(t.price.prob),
    priceNative: t.price.native,
    size: num(t.sizeContracts),
    termsEffectiveDate: TERMS_EFFECTIVE_DATE[venue],
  });
}

/** Store a heartbeat. */
export async function saveHeartbeat(db: DB, venue: VenueId, h: Heartbeat): Promise<void> {
  await db.insert(venueFeedHeartbeats).values({
    venue,
    at: new Date(h.at),
    connected: h.connected,
    contracts: h.contracts,
    fresh: h.fresh,
    staleContractIds: h.staleContractIds,
  });
}

/** Store an incident. */
export async function saveIncident(db: DB, venue: VenueId, i: Incident): Promise<void> {
  await db.insert(venueFeedIncidents).values({
    venue,
    at: new Date(i.at),
    kind: i.kind,
    contractId: i.contractId,
    detail: i.detail,
  });
}
