/**
 * Task 027 — the stored market state the paper engine starts a run from:
 * each contract's last book and status at a time and the feed's last
 * heartbeat (Task 012), by when Mantua received them; and each
 * contract's latest observed settlement (Task 013). Read-only.
 */

import { and, asc, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import type { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { latestBook, latestHeartbeat, latestStatuses } from "../venue-data/read-rows.ts";
import type { ContractStatus } from "../venue-data/model.ts";
import { exactBook } from "./book.ts";
import type { MarketState, StoredBook } from "./state.ts";

type BookRow = typeof venueBookSnapshots.$inferSelect;
export function storedBook(r: BookRow): StoredBook {
  const [bids, asks] = [r.bids as [string, string][], r.asks as [string, string][]];
  return {
    receivedAt: r.receivedAt.getTime(),
    venueTs: r.venueTs.getTime(),
    hash: r.hash,
    source: r.source,
    bids,
    asks,
    book: exactBook(bids, asks),
  };
}

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param ids the contracts
 * @param t unix ms
 * @returns each contract's last book and status at t, and the feed's last heartbeat
 */
export async function marketAt(db: DB, venue: string, ids: readonly string[], t: number) {
  const at = new Date(t);
  const markets = new Map<string, MarketState>();
  const statuses = ids.length ? await latestStatuses(db, [...ids], at) : [];
  for (const id of ids) {
    const b = await latestBook(db, id, at);
    const s = statuses.find((x) => x.contractId === id);
    markets.set(id, {
      book: b ? storedBook(b) : null,
      status: (s?.status as ContractStatus | undefined) ?? null,
    });
  }
  return { markets, heartbeat: await latestHeartbeat(db, venue, at) };
}

/** Each contract's latest observed settlement at or before t (what the venue paid per contract). */
export async function settlementsAt(db: DB, ids: readonly string[], t: number) {
  if (ids.length === 0) return new Map<string, { payout: string; at: number }>();
  const cs = contractSettlements;
  const rows = await db
    .select()
    .from(cs)
    .where(and(inArray(cs.contractId, [...ids]), lte(cs.observedAt, new Date(t))))
    .orderBy(asc(cs.observedAt));
  return new Map(
    rows.map((r) => [r.contractId, { payout: r.actualPayout, at: r.observedAt.getTime() }]),
  );
}
