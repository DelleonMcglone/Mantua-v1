/**
 * Task 101 — the venue benchmark's database half: the venue ledger (every
 * row, quarantine flagged), the sportsbook observation at each checkpoint
 * (the earliest `t24` / `t1` row per game across feeds), and the scored
 * forecast records the calibration view already reads. Read-only.
 */

import { asc, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { marketObservations } from "../../db/schema/market-observations.ts";
import { venueObservations } from "../../db/schema/venue-observations.ts";
import { readScoredRecords } from "../forecast/calibration-read.ts";
import { POLYMARKET_VENUE } from "./polymarket-plan.ts";
import {
  CHECKPOINTS,
  venueBenchmark,
  type BookCheckpointRow,
  type Checkpoint,
  type VenueBenchmark,
  type VenueLedgerRow,
} from "./venue-benchmark.ts";

const isCheckpoint = (s: string): s is Checkpoint => (CHECKPOINTS as readonly string[]).includes(s);

export async function readVenueRows(db: DB): Promise<VenueLedgerRow[]> {
  const rows = await db
    .select({
      providerEventId: venueObservations.providerEventId,
      label: venueObservations.label,
      homePriceBps: venueObservations.homePriceBps,
      quarantinedAt: venueObservations.quarantinedAt,
      venue: venueObservations.venue,
    })
    .from(venueObservations);
  return rows
    .filter((r) => r.venue === POLYMARKET_VENUE && isCheckpoint(r.label))
    .map((r) => ({
      providerEventId: r.providerEventId,
      label: r.label as Checkpoint,
      homePriceBps: r.homePriceBps,
      quarantined: r.quarantinedAt !== null,
    }));
}

/** The earliest sportsbook observation per (game, checkpoint), whichever feed wrote it. */
export async function readBookCheckpointRows(db: DB): Promise<BookCheckpointRow[]> {
  const rows = await db
    .select({
      providerEventId: marketObservations.providerEventId,
      label: marketObservations.label,
      homeImpliedBps: marketObservations.homeImpliedBps,
    })
    .from(marketObservations)
    .where(inArray(marketObservations.label, [...CHECKPOINTS]))
    .orderBy(asc(marketObservations.observedAt));
  const first = new Map<string, BookCheckpointRow>();
  for (const r of rows) {
    if (!isCheckpoint(r.label)) continue;
    const key = `${r.providerEventId}:${r.label}`;
    if (!first.has(key)) {
      first.set(key, {
        providerEventId: r.providerEventId,
        label: r.label,
        homeImpliedBps: r.homeImpliedBps,
      });
    }
  }
  return [...first.values()];
}

export async function buildVenueBenchmark(db: DB, now: Date = new Date()): Promise<VenueBenchmark> {
  const [records, venueRows, bookRows] = await Promise.all([
    readScoredRecords(db),
    readVenueRows(db),
    readBookCheckpointRows(db),
  ]);
  return venueBenchmark(records, venueRows, bookRows, now);
}
