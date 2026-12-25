/**
 * Task 027 — everything Mantua stored for some contracts after one time
 * and up to another, in the order it was received: books, trades, status
 * changes, the feed's heartbeats (Task 012) and observed settlements
 * (Task 013). Quarantined rows are skipped. Nothing received after `to`
 * is read, so a replay cannot look ahead. Read-only.
 */

import { and, asc, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSettlements } from "../../db/schema/contract-spec.ts";
import { venueBookSnapshots, venueTrades } from "../../db/schema/venue-data-books.ts";
import { venueContractStatus } from "../../db/schema/venue-data-contracts.ts";
import { venueFeedHeartbeats } from "../../db/schema/venue-data-feed.ts";
import type { ContractStatus } from "../venue-data/model.ts";
import { anyVenue } from "../venue-data/read-rows.ts";
import { micro } from "../pnl/dec.ts";
import type { MarketEvent } from "./engine.ts";
import { storedBook } from "./market-read.ts";

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param ids the contracts
 * @param from exclusive, unix ms
 * @param to inclusive, unix ms
 * @returns what was received in (from, to], in receive order
 */
export async function marketEvents(
  db: DB,
  venue: string,
  ids: readonly string[],
  from: number,
  to: number,
): Promise<MarketEvent[]> {
  if (ids.length === 0) return [];
  const [f, t] = [new Date(from), new Date(to)];
  const list = [...ids];
  const b = venueBookSnapshots;
  const books = await db
    .select()
    .from(b)
    .where(
      and(
        anyVenue(b.venue),
        inArray(b.contractId, list),
        gt(b.receivedAt, f),
        lte(b.receivedAt, t),
        isNull(b.quarantinedAt),
      ),
    )
    .orderBy(asc(b.receivedAt), asc(b.id));
  const tr = venueTrades;
  const trades = await db
    .select()
    .from(tr)
    .where(
      and(
        anyVenue(tr.venue),
        inArray(tr.contractId, list),
        gt(tr.receivedAt, f),
        lte(tr.receivedAt, t),
        isNull(tr.quarantinedAt),
      ),
    )
    .orderBy(asc(tr.receivedAt), asc(tr.id));
  const st = venueContractStatus;
  const statuses = await db
    .select()
    .from(st)
    .where(
      and(
        anyVenue(st.venue),
        inArray(st.contractId, list),
        gt(st.observedAt, f),
        lte(st.observedAt, t),
        isNull(st.quarantinedAt),
      ),
    )
    .orderBy(asc(st.observedAt), asc(st.id));
  const hb = venueFeedHeartbeats;
  const beats = await db
    .select()
    .from(hb)
    .where(and(eq(hb.venue, venue), gt(hb.at, f), lte(hb.at, t)))
    .orderBy(asc(hb.at), asc(hb.id));
  const cs = contractSettlements;
  const settled = await db
    .select()
    .from(cs)
    .where(and(inArray(cs.contractId, list), gt(cs.observedAt, f), lte(cs.observedAt, t)));
  const out: MarketEvent[] = [
    ...books.map((r) => ({
      kind: "book" as const,
      at: r.receivedAt.getTime(),
      contractId: r.contractId,
      book: storedBook(r),
    })),
    ...trades.map((r) => ({
      kind: "trade" as const,
      at: r.receivedAt.getTime(),
      contractId: r.contractId,
      id: r.id,
      price: micro(r.price),
      size: r.size === null ? null : micro(r.size),
    })),
    ...statuses.map((r) => ({
      kind: "status" as const,
      at: r.observedAt.getTime(),
      contractId: r.contractId,
      status: r.status as ContractStatus,
    })),
    ...beats.map((r) => ({
      kind: "heartbeat" as const,
      at: r.at.getTime(),
      staleContractIds: r.staleContractIds as string[],
    })),
    ...settled.map((r) => ({
      kind: "settlement" as const,
      at: r.observedAt.getTime(),
      contractId: r.contractId,
      why: `contract settled at ${r.actualPayout} a contract`,
    })),
  ];
  return out.sort((a, b2) => a.at - b2.at);
}
