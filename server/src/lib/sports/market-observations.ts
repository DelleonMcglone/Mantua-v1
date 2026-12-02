/**
 * Task 081 — which odds observations to keep, and the recorder that keeps
 * them (calibration brief §5, owner decision: capture 24 h and 1 h before
 * kickoff; the 1 h snapshot is the primary benchmark).
 *
 * `planObservations` is pure: given the feed's events, what is already on
 * file per event, and the clock, it returns the rows to append. Labels:
 *   open — the first observation ever for the event;
 *   t24  — the first inside 24 h of kickoff;
 *   t1   — the first inside 1 h of kickoff;
 *   tick — any other change in the implied probability.
 * Rows are never updated; the closing line is the last row before kickoff,
 * decided at read time.
 */

import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  marketObservations,
  type NewMarketObservation,
} from "../../db/schema/market-observations.ts";
import type { ProviderEvent } from "./provider.ts";

export const NO_VIG_METHOD = "proportional";
export const T24_HOURS = 24;
export const T1_HOURS = 1;

export interface ObservationState {
  labels: Set<string>;
  lastHomeImpliedBps: number | null;
}

export interface PlannedObservation extends NewMarketObservation {
  label: "open" | "t24" | "t1" | "tick";
}

function hoursTo(startsAtSeconds: number, nowMs: number): number {
  return Math.round(((startsAtSeconds * 1000 - nowMs) / 3_600_000) * 100) / 100;
}

export function planObservations(
  events: readonly ProviderEvent[],
  state: ReadonlyMap<string, ObservationState>,
  nowMs: number,
  source = "espn",
): PlannedObservation[] {
  const out: PlannedObservation[] = [];
  for (const e of events) {
    if (e.status !== "scheduled" || e.homeWinProbabilityBps === undefined) continue;
    const h = hoursTo(e.startsAt, nowMs);
    if (h <= 0) continue;
    const s = state.get(e.providerEventId) ?? {
      labels: new Set<string>(),
      lastHomeImpliedBps: null,
    };
    let label: PlannedObservation["label"] | null = null;
    if (!s.labels.has("open")) label = "open";
    else if (h <= T1_HOURS && !s.labels.has("t1")) label = "t1";
    else if (h <= T24_HOURS && h > T1_HOURS && !s.labels.has("t24")) label = "t24";
    else if (s.lastHomeImpliedBps !== e.homeWinProbabilityBps) label = "tick";
    if (label === null) continue;
    const raw = e.rawOdds;
    out.push({
      providerEventId: e.providerEventId,
      league: e.league,
      kickoffAt: new Date(e.startsAt * 1000),
      observedAt: new Date(nowMs),
      source,
      sportsbook: raw?.provider ?? null,
      oddsType: raw?.homeMoneyline && raw.awayMoneyline ? "moneyline" : "spread",
      rawHomeOdds: raw?.homeMoneyline ?? null,
      rawAwayOdds: raw?.awayMoneyline ?? null,
      spread: raw?.spread === null || raw?.spread === undefined ? null : String(raw.spread),
      homeImpliedBps: e.homeWinProbabilityBps,
      noVigMethod: NO_VIG_METHOD,
      label,
      hoursToKickoff: String(h),
      provenance: { feed: source, home: e.home.abbreviation, away: e.away.abbreviation },
    });
  }
  return out;
}

/** What is on file for these events: labels seen and the last implied line. */
export async function observationState(
  db: DB,
  providerEventIds: readonly string[],
): Promise<Map<string, ObservationState>> {
  const map = new Map<string, ObservationState>();
  if (providerEventIds.length === 0) return map;
  const rows = await db
    .select({
      providerEventId: marketObservations.providerEventId,
      label: marketObservations.label,
      homeImpliedBps: marketObservations.homeImpliedBps,
      observedAt: marketObservations.observedAt,
    })
    .from(marketObservations)
    .where(inArray(marketObservations.providerEventId, [...providerEventIds]))
    .orderBy(desc(marketObservations.observedAt));
  for (const r of rows) {
    const s = map.get(r.providerEventId) ?? { labels: new Set<string>(), lastHomeImpliedBps: null };
    s.labels.add(r.label);
    // Rows arrive newest first: the first one seen per event is the latest.
    s.lastHomeImpliedBps ??= r.homeImpliedBps;
    map.set(r.providerEventId, s);
  }
  return map;
}

/** Append the observations this tick warrants. Returns how many were written. */
export async function recordMarketObservations(
  db: DB,
  events: readonly ProviderEvent[],
  now: Date = new Date(),
  source = "espn",
): Promise<number> {
  const candidates = events.filter(
    (e) => e.status === "scheduled" && e.homeWinProbabilityBps !== undefined,
  );
  if (candidates.length === 0) return 0;
  const state = await observationState(
    db,
    candidates.map((e) => e.providerEventId),
  );
  const rows = planObservations(candidates, state, now.getTime(), source);
  if (rows.length === 0) return 0;
  await db.insert(marketObservations).values(rows);
  return rows.length;
}

/** The last observation before kickoff for one event, or null. */
export async function closingObservation(db: DB, providerEventId: string) {
  const rows = await db
    .select()
    .from(marketObservations)
    .where(and(eq(marketObservations.providerEventId, providerEventId)))
    .orderBy(desc(marketObservations.observedAt))
    .limit(50);
  return rows.find((r) => Number(r.hoursToKickoff) > 0) ?? null;
}
