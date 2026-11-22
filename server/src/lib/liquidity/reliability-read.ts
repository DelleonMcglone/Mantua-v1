/**
 * Task 017 — the venue's measured depth reliability and one contract's
 * recent activity, at as_of. Reliability pools every contract on the venue
 * over the lookback: the fragile share is fragile appearances over all
 * appearances; the refill share is the event-weighted mean of each
 * contract's median. Fewer than MIN_EVENTS of either leaves that measure
 * unmeasured (null), which the label and the capacity treat conservatively.
 */

import type { DB } from "../../db/client.ts";
import type { Reliability } from "./label.ts";
import { LOOKBACK_MS, sizedTops, tradesOf } from "./read.ts";
import { quoteStability, resilience } from "./reliability.ts";

export const MIN_EVENTS = 30;
const DAY = 86_400_000;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
export interface VenueReliability extends Reliability {
  appearances: number;
  refillEvents: number;
  /** Trades that took the best level below 80% of its size; recovery time is measured on these. */
  dentedEvents: number;
  medianRecoveryMs: number | null;
  pulledBeforeTrade: number | null;
}
const cache = new Map<string, VenueReliability>();

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param asOf unix ms
 */
export async function venueReliability(
  db: DB,
  venue: string,
  asOf: number,
): Promise<VenueReliability> {
  const key = `${venue}:${String(Math.floor(asOf / 60_000))}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [tops, trades] = await Promise.all([
    sizedTops(db, venue, asOf - LOOKBACK_MS, asOf),
    tradesOf(db, venue, asOf - LOOKBACK_MS, asOf),
  ]);
  let [appear, fragile, events, refill, pulled, tradeCount, dented] = [0, 0, 0, 0, 0, 0, 0];
  const recoveries: number[] = [];
  for (const [id, rows] of tops) {
    const tr = trades.get(id) ?? [];
    const q = quoteStability(rows, tr, asOf);
    const z = resilience(rows, tr, asOf);
    appear += q.appearances;
    fragile += (q.fragileShare ?? 0) * q.appearances;
    pulled += (q.pulledBeforeTrade ?? 0) * q.trades;
    tradeCount += q.trades;
    events += z.events;
    dented += z.dentedEvents;
    refill += (z.refillShare ?? 0) * z.events;
    if (z.medianRecoveryMs !== null) recoveries.push(z.medianRecoveryMs);
  }
  recoveries.sort((a, b) => a - b);
  const out: VenueReliability = {
    fragileShare: appear >= MIN_EVENTS ? r4(fragile / appear) : null,
    refillShare: events >= MIN_EVENTS ? r4(refill / events) : null,
    appearances: appear,
    refillEvents: events,
    dentedEvents: dented,
    medianRecoveryMs: recoveries.at(Math.floor(recoveries.length / 2)) ?? null,
    pulledBeforeTrade: tradeCount >= MIN_EVENTS ? r4(pulled / tradeCount) : null,
  };
  if (cache.size > 256) cache.clear();
  cache.set(key, out);
  return out;
}

/**
 * One contract's last 24 hours: trades, volume, the median spread, and how long since the last trade.
 * @param db the Drizzle client
 * @param venue the venue
 * @param contractId the contract
 * @param asOf unix ms
 */
export async function recentActivity(db: DB, venue: string, contractId: string, asOf: number) {
  const [tops, trades] = await Promise.all([
    sizedTops(db, venue, asOf - DAY, asOf),
    tradesOf(db, venue, asOf - LOOKBACK_MS, asOf),
  ]);
  const mine = trades.get(contractId) ?? [];
  const day = mine.filter((t) => t.t >= asOf - DAY);
  const spreads = (tops.get(contractId) ?? [])
    .flatMap((t) => (t.bid === null || t.ask === null ? [] : [t.ask - t.bid]))
    .sort((a, b) => a - b);
  const last = mine.at(-1);
  return {
    windowHours: 24,
    tradeCount: day.length,
    volumeContracts: r4(day.reduce((a, t) => a + t.size, 0)),
    medianSpread: spreads.length ? r4(spreads[Math.floor(spreads.length / 2)] ?? 0) : null,
    msSinceLastTrade: last ? asOf - last.t : null,
  };
}
