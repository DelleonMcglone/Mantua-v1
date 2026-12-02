/**
 * Task 027 — the replay's order set, from the saved configuration and a
 * fixed seed: contracts with enough recorded books in the period, random
 * moments in it, and at each moment one order priced from the book stored
 * at or before that moment only (no look-ahead): a market order, a limit
 * crossing the best ask, a limit resting at the best bid, or one resting a
 * tick below it, at one of the configured sizes. Buys only. The tick size
 * is the spec's in force at the order's own moment (`replay-plan.ts`).
 * This file holds the configuration and the database reads.
 */

import { readFileSync } from "node:fs";
import { and, gte, isNull, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { getSpec } from "../contract-spec/store.ts";
import { latestBook } from "../venue-data/read-rows.ts";
import { micro } from "../pnl/dec.ts";
import { bestAsk, bestBid } from "./book.ts";
import { storedBook } from "./market-read.ts";
import { planReplay, type PlanReads, type ReplayPlan } from "./replay-plan.ts";

export interface ReplayConfig {
  version: number;
  seed: number;
  lookbackDays: number;
  orders: number;
  maxContracts: number;
  minBooks: number;
  sizes: number[];
  kinds: ("market" | "limit_cross" | "resting_at_bid" | "resting_below_bid")[];
  restingHoldMs: number;
  startingCapital: string;
  strategy: string;
}

const FILE = new URL("../../../../docs/paper/replay-config.json", import.meta.url);
export const readReplayConfig = (url: URL = FILE): ReplayConfig =>
  JSON.parse(readFileSync(url, "utf8")) as ReplayConfig;

/** The as-of reads the plan uses: the stored book and Task 013's spec, both at the order's time. */
export const planReads = (db: DB): PlanReads => ({
  quote: async (id, at) => {
    const row = await latestBook(db, id, new Date(at));
    if (!row) return null;
    const { book } = storedBook(row);
    return { bid: bestBid(book), ask: bestAsk(book) };
  },
  spec: async (id, at) => {
    const s = await getSpec(db, id, at);
    if (!s) return null;
    const f = s.spec.trading.tickSize;
    return { tickSize: f.status === "known" ? micro(f.value) : null };
  },
});

/**
 * @param db the Drizzle client
 * @param c the configuration
 * @param accountId the replay account
 * @param from the period's start, unix ms
 * @param to the period's end, unix ms
 * @returns the orders and when each is placed, in time order, and the skipped ones by reason
 */
export async function replayOrders(
  db: DB,
  c: ReplayConfig,
  accountId: string,
  from: number,
  to: number,
): Promise<ReplayPlan> {
  const b = venueBookSnapshots;
  const contracts = await db
    .select({ id: b.contractId, n: sql<number>`count(*)::int` })
    .from(b)
    .where(
      and(
        gte(b.receivedAt, new Date(from)),
        lte(b.receivedAt, new Date(to)),
        isNull(b.quarantinedAt),
      ),
    )
    .groupBy(b.contractId)
    .having(sql`count(*) >= ${c.minBooks}`)
    .orderBy(b.contractId)
    .limit(c.maxContracts);
  return planReplay(
    c,
    accountId,
    from,
    to,
    contracts.map((x) => x.id),
    planReads(db),
  );
}
