/**
 * Task 012 (D-164) — the latest row at or before `as_of` per contract, for
 * every per-contract table the reads use. "At or before" is by our
 * received / observed time: what Mantua knew at `as_of`, never later.
 * Quarantined rows are never read (D-139 condition 6).
 */

import { and, desc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  venueBookSnapshots,
  venueTopOfBook,
  venueTrades,
} from "../../db/schema/venue-data-books.ts";
import { venueContractStatus, venueMarketStats } from "../../db/schema/venue-data-contracts.ts";
import { venueFeedHeartbeats } from "../../db/schema/venue-data-feed.ts";

/** numeric column (string) → number, null kept. */
export const n = (v: string | null): number | null => (v === null ? null : Number(v));

/** Latest top-of-book row per contract at or before `asOf`. */
export function latestTops(db: DB, ids: string[], asOf: Date) {
  const t = venueTopOfBook;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(and(inArray(t.contractId, ids), lte(t.receivedAt, asOf), isNull(t.quarantinedAt)))
    .orderBy(t.contractId, desc(t.receivedAt), desc(t.id));
}

/** Latest trade per contract at or before `asOf`. */
export function latestTrades(db: DB, ids: string[], asOf: Date) {
  const t = venueTrades;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(and(inArray(t.contractId, ids), lte(t.receivedAt, asOf), isNull(t.quarantinedAt)))
    .orderBy(t.contractId, desc(t.receivedAt), desc(t.id));
}

/** Latest status per contract at or before `asOf`. */
export function latestStatuses(db: DB, ids: string[], asOf: Date) {
  const t = venueContractStatus;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(and(inArray(t.contractId, ids), lte(t.observedAt, asOf), isNull(t.quarantinedAt)))
    .orderBy(t.contractId, desc(t.observedAt), desc(t.id));
}

/** Latest statistics per contract at or before `asOf`. */
export function latestStats(db: DB, ids: string[], asOf: Date) {
  const t = venueMarketStats;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(and(inArray(t.contractId, ids), lte(t.observedAt, asOf), isNull(t.quarantinedAt)))
    .orderBy(t.contractId, desc(t.observedAt), desc(t.id));
}

/**
 * Latest stored book of one contract at or before `asOf`.
 * @param only `withBids`: the latest that has any
 */
export async function latestBook(
  db: DB,
  contractId: string,
  asOf: Date,
  only: { withBids?: boolean } = {},
) {
  const t = venueBookSnapshots;
  const rows = await db
    .select()
    .from(t)
    .where(
      and(
        eq(t.contractId, contractId),
        lte(t.receivedAt, asOf),
        isNull(t.quarantinedAt),
        only.withBids ? sql`jsonb_array_length(${t.bids}) > 0` : undefined,
      ),
    )
    .orderBy(desc(t.receivedAt), desc(t.id))
    .limit(1);
  return rows.at(0) ?? null;
}

/** The asks of every stored book of one contract received after `after` and at or before `asOf`. */
export async function asksBetween(db: DB, contractId: string, after: Date, asOf: Date) {
  const t = venueBookSnapshots;
  const rows = await db
    .select({ asks: t.asks })
    .from(t)
    .where(
      and(
        eq(t.contractId, contractId),
        gt(t.receivedAt, after),
        lte(t.receivedAt, asOf),
        isNull(t.quarantinedAt),
      ),
    );
  return rows.map((r) => r.asks as [string, string][]);
}

/** The feed's last heartbeat at or before `asOf`. */
export async function latestHeartbeat(db: DB, venue: string, asOf: Date) {
  const t = venueFeedHeartbeats;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.venue, venue), lte(t.at, asOf)))
    .orderBy(desc(t.at), desc(t.id))
    .limit(1);
  const h = rows.at(0);
  return h ? { at: h.at.getTime(), staleContractIds: h.staleContractIds as string[] } : null;
}
