/**
 * Task 015 — the stored evidence behind two sources, read at as_of:
 *  - the contributing books' no-vig P(home) at the consensus's own as_of
 *    (estimation), pre-game quotes only, the consensus's no-vig method;
 *  - every contract's top-of-book changes on the venue over the lookback
 *    before as_of, quarantined rows excluded (price).
 * Read-only.
 */

import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { addMakerWindows, makerFillOf } from "../costs/fill-prob.ts";
import { MINUTE, venueMeasure, WEEK_MEASURE_REUSE_MS } from "../venue-data/read-once.ts";
import { contractsInWindow } from "../venue-data/read-rows.ts";
import { noVigProbabilities } from "../../db/schema/odds-snapshots.ts";
import { venueTopOfBook } from "../../db/schema/venue-data-books.ts";
import { addPriceSteps, noSteps, priceRiskOf, type PriceRisk, type TopRow } from "./price.ts";

/** How far back the price history is read. */
export const PRICE_LOOKBACK_MS = 7 * 86_400_000;

/**
 * @param db the Drizzle client
 * @param gameId the canonical game
 * @param asOf the consensus's own as_of
 * @param method the consensus's no-vig method
 */
export async function bookProbsAt(
  db: DB,
  gameId: string,
  asOf: Date,
  method: string,
): Promise<number[]> {
  const rows = await db
    .select({ p: noVigProbabilities.homeProb })
    .from(noVigProbabilities)
    .where(
      and(
        eq(noVigProbabilities.canonicalGameId, gameId),
        eq(noVigProbabilities.asOf, asOf),
        eq(noVigProbabilities.noVigMethod, method),
        eq(noVigProbabilities.inPlay, false),
      ),
    );
  return rows.map((r) => Number(r.p)).filter((p) => p > 0 && p < 1);
}

/** In-flight and settled reads: parallel tool calls at one as_of share one query. */
const measures = venueMeasure<{
  risk: PriceRisk | null;
  makerFill: ReturnType<typeof makerFillOf>;
}>(MINUTE, WEEK_MEASURE_REUSE_MS);

/** Contracts whose top-of-book changes are held in memory at once. */
export const TOPS_BATCH = 25;

const inWindow = (venue: string, from: number, to: number) =>
  and(
    eq(venueTopOfBook.venue, venue),
    gte(venueTopOfBook.receivedAt, new Date(from)),
    lte(venueTopOfBook.receivedAt, new Date(to)),
    isNull(venueTopOfBook.quarantinedAt),
  );

/** The contracts with a top-of-book change in the window, in contract-id order. */
export function contractsWithTops(
  db: DB,
  venue: string,
  from: number,
  to: number,
): Promise<string[]> {
  return contractsInWindow(db, venueTopOfBook, venue, from, to);
}

/**
 * Drop the cached measures. A batch job that evaluates many as_of times in
 * one process calls it between them, so each is measured for its own time.
 */
export function forgetTopSeries(): void {
  measures.forget();
}

/**
 * Contracts' stored top-of-book changes over the lookback before as_of,
 * quarantined rows excluded. Every contract at once is too much to hold in
 * a request: the measures below name a batch.
 * @param db the Drizzle client
 * @param venue the venue
 * @param asOf unix ms
 * @param contractIds the contracts (every one of the venue's when left out)
 */
export async function readTopSeries(
  db: DB,
  venue: string,
  asOf: number,
  contractIds?: readonly string[],
): Promise<TopRow[][]> {
  const rows = await db
    .select({
      c: venueTopOfBook.contractId,
      t: venueTopOfBook.receivedAt,
      bid: venueTopOfBook.bestBid,
      ask: venueTopOfBook.bestAsk,
    })
    .from(venueTopOfBook)
    .where(
      and(
        inWindow(venue, asOf - PRICE_LOOKBACK_MS, asOf),
        contractIds ? inArray(venueTopOfBook.contractId, [...contractIds]) : undefined,
      ),
    )
    .orderBy(asc(venueTopOfBook.contractId), asc(venueTopOfBook.receivedAt));
  const by = new Map<string, TopRow[]>();
  for (const r of rows) {
    const list = by.get(r.c) ?? [];
    list.push({
      t: r.t.getTime(),
      bid: r.bid === null ? null : Number(r.bid),
      ask: r.ask === null ? null : Number(r.ask),
    });
    by.set(r.c, list);
  }
  return [...by.values()];
}

/**
 * The price risk and the resting-order fill share, in one pass over the week.
 * Bounded (2026-12-24): a busy week of the venue's changes held at once ran
 * the trade-calls replay out of memory. Measured a batch of contracts at a
 * time, in the order one read gives them; only the steps are kept.
 */
function topMeasuresAt(db: DB, venue: string, asOf: number) {
  // shared by a slate's many contracts at one as_of (`read-once.ts` says for how long)
  return measures.at(venue, asOf, async () => {
    const ids = await contractsWithTops(db, venue, asOf - PRICE_LOOKBACK_MS, asOf);
    const steps = noSteps();
    const windows = { filled: 0, pairs: 0 };
    for (let i = 0; i < ids.length; i += TOPS_BATCH) {
      const series = await readTopSeries(db, venue, asOf, ids.slice(i, i + TOPS_BATCH));
      addPriceSteps(steps, series);
      addMakerWindows(windows, series);
    }
    return { risk: ids.length ? priceRiskOf(steps) : null, makerFill: makerFillOf(windows) };
  });
}

/**
 * @param db the Drizzle client
 * @param venue the venue
 * @param asOf unix ms
 * @returns the measured price risk by bucket, or null without stored history
 */
export const priceRiskAt = async (db: DB, venue: string, asOf: number): Promise<PriceRisk | null> =>
  (await topMeasuresAt(db, venue, asOf)).risk;

/** Task 016's chance that a resting buy fills, over the same week. */
export const makerFillAt = async (db: DB, venue: string, asOf: number) =>
  (await topMeasuresAt(db, venue, asOf)).makerFill;
