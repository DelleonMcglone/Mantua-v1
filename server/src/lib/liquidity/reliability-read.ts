/**
 * Task 017 — the venue's measured depth reliability and one contract's
 * recent activity, at as_of. Reliability pools every contract on the venue
 * over the lookback, in total and by the liquidity level of the book each
 * event happened on (Task 015's spread buckets): the fragile share is
 * fragile appearances over all appearances; the refill share (the best
 * ask's size five minutes after a buy over its size before, at whatever
 * price) is the event-weighted mean of each contract's median. A book is judged by its
 * own level's numbers. Fewer than MIN_EVENTS of either leaves that measure
 * unmeasured (null), which the label and the capacity treat conservatively.
 */

import type { DB } from "../../db/client.ts";
import { readOnce } from "../venue-data/read-once.ts";
import type { Reliability } from "./label.ts";
import { LOOKBACK_MS, sizedTops, tradesOf } from "./read.ts";
import { bucketOf, type Bucket } from "../uncertainty/price.ts";
import { contractsWithTops, TOPS_BATCH } from "../uncertainty/read.ts";
import {
  quoteStability,
  resilience,
  type EventFilter,
  type SizedTop,
  type Trade,
} from "./reliability.ts";

export const MIN_EVENTS = 30;
const DAY = 86_400_000;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
export interface LevelReliability extends Reliability {
  appearances: number;
  refillEvents: number;
  /** Trades that took the best level below 80% of its size; recovery time is measured on these. */
  dentedEvents: number;
  medianRecoveryMs: number | null;
  /** The share of taken depth back at the old price (reported; not the label's test). */
  samePriceRefillShare: number | null;
  /** The best ask 5 minutes after a buy minus the best ask before it: the lasting price move. */
  medianPriceMove: number | null;
}
export interface VenueReliability extends LevelReliability {
  pulledBeforeTrade: number | null;
  /** The same measures for events on books of each liquidity level (spread ≤ 1¢, ≤ 3¢, wider). */
  byLevel: Record<Bucket, LevelReliability>;
}
/** In-flight and settled reads: parallel tool calls at one as_of share one read. */
const cache = new Map<string, Promise<VenueReliability>>();
const LEVELS: readonly Bucket[] = ["tight", "medium", "wide"];
const levelOf = (s: SizedTop): Bucket =>
  bucketOf(s.bid === null || s.bid === undefined || s.ask === null ? null : s.ask - s.bid);

/** One level's measures, added contract by contract; the rows are not kept. */
function measure(asOf: number, only?: EventFilter) {
  let [appear, fragile, events, refill, pulled, tradeCount, dented] = [0, 0, 0, 0, 0, 0, 0];
  let [same, move] = [0, 0];
  const recoveries: number[] = [];
  const add = (rows: readonly SizedTop[], tr: readonly Trade[]): void => {
    const q = quoteStability(rows, tr, asOf, only);
    const z = resilience(rows, tr, asOf, only);
    appear += q.appearances;
    fragile += (q.fragileShare ?? 0) * q.appearances;
    pulled += (q.pulledBeforeTrade ?? 0) * q.trades;
    tradeCount += q.trades;
    events += z.events;
    dented += z.dentedEvents;
    refill += (z.refillShare ?? 0) * z.events;
    same += (z.samePriceRefillShare ?? 0) * z.events;
    move += (z.medianPriceMove ?? 0) * z.events;
    if (z.medianRecoveryMs !== null) recoveries.push(z.medianRecoveryMs);
  };
  const result = () => {
    recoveries.sort((a, b) => a - b);
    const level: LevelReliability = {
      fragileShare: appear >= MIN_EVENTS ? r4(fragile / appear) : null,
      refillShare: events >= MIN_EVENTS ? r4(refill / events) : null,
      appearances: appear,
      refillEvents: events,
      dentedEvents: dented,
      medianRecoveryMs: recoveries.at(Math.floor(recoveries.length / 2)) ?? null,
      samePriceRefillShare: events >= MIN_EVENTS ? r4(same / events) : null,
      medianPriceMove: events >= MIN_EVENTS ? r4(move / events) : null,
    };
    return { level, pulledBeforeTrade: tradeCount >= MIN_EVENTS ? r4(pulled / tradeCount) : null };
  };
  return { add, result };
}

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param asOf unix ms
 * @returns the venue's pooled measures and the same by liquidity level
 */
export function venueReliability(db: DB, venue: string, asOf: number): Promise<VenueReliability> {
  const key = `${venue}:${String(Math.floor(asOf / 60_000))}`;
  return readOnce(cache, key, () => measureVenue(db, venue, asOf));
}

async function measureVenue(db: DB, venue: string, asOf: number): Promise<VenueReliability> {
  const from = asOf - LOOKBACK_MS;
  const ids = await contractsWithTops(db, venue, from, asOf);
  // only these contracts' trades are looked up below; naming them lets the read use the index
  const trades = await tradesOf(db, venue, from, asOf, ids);
  const all = measure(asOf);
  const at = (b: Bucket) => measure(asOf, (s) => levelOf(s) === b);
  const by = { tight: at("tight"), medium: at("medium"), wide: at("wide") };
  // Bounded (2026-12-24): a batch of contracts' changes in memory at a time
  for (let i = 0; i < ids.length; i += TOPS_BATCH)
    for (const [id, rows] of await sizedTops(db, venue, from, asOf, ids.slice(i, i + TOPS_BATCH)))
      for (const m of [all, by.tight, by.medium, by.wide]) m.add(rows, trades.get(id) ?? []);
  const pooled = all.result();
  return {
    ...pooled.level,
    pulledBeforeTrade: pooled.pulledBeforeTrade,
    byLevel: {
      tight: by.tight.result().level,
      medium: by.medium.result().level,
      wide: by.wide.result().level,
    },
  };
}

/**
 * The reliability that applies to one book: its own liquidity level's.
 * A level without enough events is unmeasured there (the venue's pooled
 * numbers are not borrowed: they are dominated by other kinds of book).
 * @param v the venue's measures
 * @param spread the book's spread at as_of, or null without both sides
 */
export function reliabilityFor(
  v: VenueReliability,
  spread: number | null,
): Reliability & { level: Bucket } {
  const level = bucketOf(spread);
  return {
    level,
    fragileShare: v.byLevel[level].fragileShare,
    refillShare: v.byLevel[level].refillShare,
  };
}

export { LEVELS };

/**
 * One contract's last 24 hours: trades, volume, the median spread, and how long since the last trade.
 * @param db the Drizzle client
 * @param venue the venue
 * @param contractId the contract
 * @param asOf unix ms
 */
export async function recentActivity(db: DB, venue: string, contractId: string, asOf: number) {
  const [tops, trades] = await Promise.all([
    sizedTops(db, venue, asOf - DAY, asOf, [contractId]),
    tradesOf(db, venue, asOf - LOOKBACK_MS, asOf, [contractId]),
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
    /** The widest spread in the window (Task 019's spread scenario). */
    spreadHigh: spreads.length ? r4(spreads.at(-1) ?? 0) : null,
    msSinceLastTrade: last ? asOf - last.t : null,
  };
}
