/**
 * Task 012 (D-164) — Postgres writes for contracts, status history and
 * statistics. Contracts are upserted (current state); status and
 * statistics are appended.
 */

import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  venueContractStatus,
  venueContracts,
  venueMarketStats,
} from "../../db/schema/venue-data-contracts.ts";
import type { VenueContract, VenueId } from "./model.ts";
import type { StatusRow } from "./sink.ts";
import { TERMS_EFFECTIVE_DATE } from "./terms.ts";

const num = (n: number | null): string | null => (n === null ? null : String(n));
const time = (ms: number | null): Date | null => (ms === null ? null : new Date(ms));

/** Upsert contracts (first seen at `at`). */
export async function saveContracts(
  db: DB,
  venue: VenueId,
  cs: readonly VenueContract[],
  at: number,
): Promise<void> {
  if (cs.length === 0) return;
  const terms = TERMS_EFFECTIVE_DATE[venue];
  const rows = cs.map((c) => ({
    venue,
    contractId: c.contractId,
    eventId: c.eventId,
    marketId: c.marketId,
    title: c.title,
    marketKind: c.marketKind,
    outcomeLabel: c.outcomeLabel,
    line: num(c.line),
    rawWording: c.rawWording,
    startsAt: time(c.startsAt),
    homeName: c.home.name,
    homeAlias: c.home.alias,
    awayName: c.away.name,
    awayAlias: c.away.alias,
    tickSize: num(c.tickSize),
    minOrderSize: num(c.minOrderSize),
    firstSeenAt: new Date(at),
    termsEffectiveDate: terms,
  }));
  await db
    .insert(venueContracts)
    .values(rows)
    .onConflictDoUpdate({
      target: [venueContracts.venue, venueContracts.contractId],
      set: {
        title: sql`excluded.title`,
        line: sql`excluded.line`,
        rawWording: sql`excluded.raw_wording`,
        startsAt: sql`excluded.starts_at`,
        tickSize: sql`excluded.tick_size`,
        minOrderSize: sql`excluded.min_order_size`,
        termsEffectiveDate: sql`excluded.terms_effective_date`,
        updatedAt: sql`now()`,
      },
    });
}

/** Append venue statistics. */
export async function saveStats(
  db: DB,
  venue: VenueId,
  cs: readonly VenueContract[],
  at: number,
): Promise<void> {
  if (cs.length === 0) return;
  const terms = TERMS_EFFECTIVE_DATE[venue];
  await db.insert(venueMarketStats).values(
    cs.map((c) => ({
      venue,
      contractId: c.contractId,
      observedAt: new Date(at),
      volume24hUsd: num(c.stats.volume24hUsd),
      volumeTotalUsd: num(c.stats.volumeTotalUsd),
      openInterest: num(c.stats.openInterest),
      tradeCount: num(c.stats.tradeCount),
      liquidityUsd: num(c.stats.liquidityUsd),
      termsEffectiveDate: terms,
    })),
  );
}

/** Append status changes. */
export async function saveStatuses(
  db: DB,
  venue: VenueId,
  rows: readonly StatusRow[],
): Promise<void> {
  if (rows.length === 0) return;
  const terms = TERMS_EFFECTIVE_DATE[venue];
  await db.insert(venueContractStatus).values(
    rows.map((r) => ({
      venue,
      contractId: r.contractId,
      status: r.status,
      result: r.result,
      observedAt: new Date(r.at),
      termsEffectiveDate: terms,
    })),
  );
}
