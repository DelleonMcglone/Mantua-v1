/**
 * Task 012 (D-164) — the latest row at or before `as_of` per contract, for
 * every per-contract table the reads use. "At or before" is by our
 * received / observed time: what Mantua knew at `as_of`, never later.
 * Quarantined rows are never read (D-139 condition 6).
 */

import { and, desc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import {
  venueBookSnapshots,
  venueTopOfBook,
  venueTrades,
} from "../../db/schema/venue-data-books.ts";
import { venueContractStatus, venueMarketStats } from "../../db/schema/venue-data-contracts.ts";
import { venueFeedHeartbeats } from "../../db/schema/venue-data-feed.ts";
import { VENUE_IDS } from "./model.ts";

/**
 * True for every row of a venue with an adapter, and only those are stored.
 * The indexes of these tables begin with the venue, so a read by contract
 * alone goes through the whole table; naming the venues lets it use the index.
 */
export const anyVenue = (venue: AnyPgColumn): SQL => inArray(venue, [...VENUE_IDS]);

interface Rows {
  id: AnyPgColumn;
  venue: AnyPgColumn;
  contractId: AnyPgColumn;
  quarantinedAt: AnyPgColumn;
}

/**
 * The id of each contract's newest row on each venue at or before `asOf`: one
 * short index lookup for each, however much is stored.
 */
const isNewest = (t: Rows, at: AnyPgColumn, ids: readonly string[], asOf: Date, only?: SQL): SQL =>
  sql`${t.id} in (
    select (
      select ${t.id} from ${t.id.table}
      where ${and(
        sql`${t.venue} = wanted_venue.v`,
        sql`${t.contractId} = wanted_contract.c`,
        lte(at, asOf),
        isNull(t.quarantinedAt),
        only,
      )}
      order by ${at} desc, ${t.id} desc
      limit 1
    )
    from unnest(${sql.param([...VENUE_IDS])}::text[]) as wanted_venue (v)
    cross join unnest(${sql.param([...ids])}::text[]) as wanted_contract (c)
  )`;

/**
 * The venue's contracts with a usable row received in a window, in contract-id
 * order. Steps through the index from one contract to the next and asks each
 * for one row in the window; `select distinct` reads the whole table. A
 * subquery of a select: Postgres refuses any change to a row in there.
 */
export async function contractsInWindow(
  db: DB,
  t: typeof venueBookSnapshots | typeof venueTopOfBook,
  venue: string,
  from: number,
  to: number,
): Promise<string[]> {
  const first = (after?: SQL) =>
    sql`(select ${t.contractId} from ${t}
      where ${and(eq(t.venue, venue), after && sql`${t.contractId} > ${after}`)}
      order by ${t.contractId} limit 1)`;
  const listed = sql`(
    with recursive every (id) as (
      select ${first()}
      union all
      select ${first(sql`every.id`)} from every where every.id is not null
    )
    select every.id from every
    where every.id is not null and exists (
      select 1 from ${t} where ${and(
        eq(t.venue, venue),
        sql`${t.contractId} = every.id`,
        gte(t.receivedAt, new Date(from)),
        lte(t.receivedAt, new Date(to)),
        isNull(t.quarantinedAt),
      )}
    )
  ) as listed`;
  const rows = await db
    .select({ id: sql<string>`listed.id` })
    .from(listed)
    .orderBy(sql`listed.id`);
  return rows.map((r) => r.id);
}

/** numeric column (string) → number, null kept. */
export const n = (v: string | null): number | null => (v === null ? null : Number(v));

/** Latest top-of-book row per contract at or before `asOf`. */
export function latestTops(db: DB, ids: string[], asOf: Date) {
  const t = venueTopOfBook;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(isNewest(t, t.receivedAt, ids, asOf))
    .orderBy(t.contractId, desc(t.receivedAt), desc(t.id));
}

/** Latest trade per contract at or before `asOf`. */
export function latestTrades(db: DB, ids: string[], asOf: Date) {
  const t = venueTrades;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(isNewest(t, t.receivedAt, ids, asOf))
    .orderBy(t.contractId, desc(t.receivedAt), desc(t.id));
}

/** Latest status per contract at or before `asOf`. */
export function latestStatuses(db: DB, ids: string[], asOf: Date) {
  const t = venueContractStatus;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(isNewest(t, t.observedAt, ids, asOf))
    .orderBy(t.contractId, desc(t.observedAt), desc(t.id));
}

/** Latest statistics per contract at or before `asOf`. */
export function latestStats(db: DB, ids: string[], asOf: Date) {
  const t = venueMarketStats;
  return db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(isNewest(t, t.observedAt, ids, asOf))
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
      isNewest(
        t,
        t.receivedAt,
        [contractId],
        asOf,
        only.withBids ? sql`jsonb_array_length(${t.bids}) > 0` : undefined,
      ),
    )
    .orderBy(desc(t.receivedAt), desc(t.id))
    .limit(1);
  return rows.at(0) ?? null;
}

/**
 * The lowest price one contract was offered at, in the newest stored book at
 * or before `asOf` and every one received after `after`; null when it was not.
 * Taken in the database: a day of books can hold more levels than fit a call.
 */
export async function lowestAsk(db: DB, contractId: string, after: Date, asOf: Date) {
  const newest = await latestBook(db, contractId, asOf);
  if (!newest) return null;
  const t = venueBookSnapshots;
  const rows = await db
    .select({ price: sql<string | null>`min((ask ->> 0)::numeric)` })
    .from(t)
    .crossJoin(sql`jsonb_array_elements(${t.asks}) as ask`)
    .where(
      and(
        anyVenue(t.venue),
        eq(t.contractId, contractId),
        or(eq(t.id, newest.id), gt(t.receivedAt, after)),
        lte(t.receivedAt, asOf),
        isNull(t.quarantinedAt),
      ),
    );
  return n(rows.at(0)?.price ?? null);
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
