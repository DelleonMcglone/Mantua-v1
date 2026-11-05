/**
 * Task 100 (D-139, D-140) — the Polymarket evaluation ledger's database
 * half. The live tick, when `POLYMARKET_OBSERVATIONS_ENABLED=1`, reads
 * what is already on file, plans this tick's candidates
 * (`polymarket-plan.ts`), collects the venue's quotes and appends them to
 * `venue_observations`. Internal only: no route serves these rows, nothing
 * prices or trades on them, and the result carries counts, never a price.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  venueObservations,
  type VenueObservationLabel,
} from "../../db/schema/venue-observations.ts";
import type { ProviderEvent } from "../sports/provider.ts";
import { PolymarketGamma, type VenueEventSource } from "./polymarket-gamma.ts";
import {
  collectVenueRows,
  planVenueCandidates,
  POLYMARKET_VENUE,
  type VenueCollection,
  type VenueState,
} from "./polymarket-plan.ts";

export { POLYMARKET_VENUE } from "./polymarket-plan.ts";

export async function venueState(db: DB, providerEventIds: readonly string[]): Promise<VenueState> {
  const recorded = new Map<string, Set<VenueObservationLabel>>();
  if (providerEventIds.length === 0) return { recorded };
  const rows = await db
    .select({ providerEventId: venueObservations.providerEventId, label: venueObservations.label })
    .from(venueObservations)
    .where(
      and(
        eq(venueObservations.venue, POLYMARKET_VENUE),
        inArray(venueObservations.providerEventId, [...providerEventIds]),
      ),
    );
  for (const r of rows) {
    if (r.label !== "t24" && r.label !== "t1") continue;
    const s = recorded.get(r.providerEventId) ?? new Set<VenueObservationLabel>();
    s.add(r.label);
    recorded.set(r.providerEventId, s);
  }
  return { recorded };
}

export interface VenueRecordResult extends Omit<VenueCollection, "rows"> {
  candidates: number;
  written: number;
}

/** One client per lambda instance, so its breaker state carries across ticks. */
let defaultSource: VenueEventSource | null = null;

/** Record this tick's venue quotes. Returns counts only; no price leaves here. */
export async function recordPolymarketObservations(
  db: DB,
  events: readonly ProviderEvent[],
  now: Date = new Date(),
  source: VenueEventSource = (defaultSource ??= new PolymarketGamma()),
): Promise<VenueRecordResult> {
  const scheduled = events.filter((e) => e.status === "scheduled" && e.league === "nfl");
  const state = await venueState(
    db,
    scheduled.map((e) => e.providerEventId),
  );
  const candidates = planVenueCandidates(scheduled, state, now);
  const { rows, ...rest } = await collectVenueRows(candidates, source, now);
  if (rows.length > 0) await db.insert(venueObservations).values(rows);
  return { ...rest, candidates: candidates.length, written: rows.length };
}
