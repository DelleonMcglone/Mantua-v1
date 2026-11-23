/**
 * Task 027 — the replay's order set, from the saved configuration and a
 * fixed seed: contracts with enough recorded books in the period, random
 * moments in it, and at each moment one order priced from the book stored
 * at or before that moment only (no look-ahead): a market order, a limit
 * crossing the best ask, a limit resting at the best bid, or one resting a
 * tick below it, at one of the configured sizes. Buys only.
 */

import { readFileSync } from "node:fs";
import { and, gte, isNull, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { latestBook } from "../venue-data/read-rows.ts";
import { micro, type Micro } from "../pnl/dec.ts";
import { bestAsk, bestBid } from "./book.ts";
import { storedBook } from "./market-read.ts";
import type { OrderRequest } from "./types.ts";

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

/** A seeded generator in [0, 1) (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param db the Drizzle client
 * @param c the configuration
 * @param accountId the replay account
 * @param from the period's start, unix ms
 * @param to the period's end, unix ms
 * @param tick each contract's tick size
 * @returns the orders and when each is placed, in time order
 */
export async function replayOrders(
  db: DB,
  c: ReplayConfig,
  accountId: string,
  from: number,
  to: number,
  tick: (contractId: string) => Promise<Micro | null>,
): Promise<{ at: number; kind: string; order: OrderRequest }[]> {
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
  if (contracts.length === 0) return [];
  const rand = seeded(c.seed);
  const out: { at: number; kind: string; order: OrderRequest }[] = [];
  for (let k = 0; k < c.orders; k++) {
    const id = contracts[Math.floor(rand() * contracts.length)].id;
    const at = Math.floor(from + rand() * (to - from - c.restingHoldMs));
    const kind = c.kinds[k % c.kinds.length];
    const size = c.sizes[Math.floor(rand() * c.sizes.length)];
    const row = await latestBook(db, id, new Date(at));
    const book = row ? storedBook(row).book : null;
    const [bid, ask, t] = [
      book ? bestBid(book) : null,
      book ? bestAsk(book) : null,
      await tick(id),
    ];
    if (bid === null || ask === null || t === null) continue;
    const limit =
      kind === "market"
        ? null
        : kind === "limit_cross"
          ? ask
          : kind === "resting_at_bid"
            ? bid
            : bid - t;
    if (limit !== null && limit < t) continue;
    out.push({
      at,
      kind,
      order: {
        accountId,
        contractId: id,
        side: "buy",
        kind: kind === "market" ? "market" : "limit",
        quantity: micro(size),
        limitPrice: limit,
        tif: kind === "market" || kind === "limit_cross" ? "IOC" : "GTD",
        expiresAt: kind.startsWith("resting") ? at + c.restingHoldMs : null,
        links: null,
        // replay orders are the configured test set, run in a rolled-back shadow ledger: no preview
        previewId: null,
      },
    });
  }
  return out.sort((x, y) => x.at - y.at);
}
