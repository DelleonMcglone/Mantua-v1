/**
 * Task 016 — `estimate_costs(contract_id, side, size, as_of, order_type,
 * path)`: reads what the estimate needs at as_of (the contract bought and
 * its spec, the stored book and whether it is fresh, the venue's fee
 * schedule versions, the measured price movement) and returns the costs
 * object. A stale or missing book, or no spec, gives no estimate.
 */

import type { DB } from "../../db/client.ts";
import { getSpec } from "../contract-spec/store.ts";
import { bookAt, contractBought } from "../ev/ev-read-parts.ts";
import { bucketOf } from "../uncertainty/price.ts";
import { priceRiskAt, topSeriesAt } from "../uncertainty/read.ts";
import { makeBook, topOfBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { estimateCosts } from "./estimate.ts";
import type { OrderType } from "./fees.ts";
import { makerFillProbability } from "./fill-prob.ts";
import { versionsOf } from "./store.ts";
import type { CostPath, CostResult } from "./types.ts";

const levels = (rows: [string, string][]): BookLevel[] =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes, or no (the other outcome token of the market)
 * @param size contracts
 * @param asOf unix ms
 * @param orderType taker (default) or maker
 * @param path hold to settlement (default) or close before it
 */
export async function estimateCostsAt(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  size: number,
  asOf: number,
  orderType: OrderType = "taker",
  path: CostPath = "hold_to_settlement",
): Promise<CostResult> {
  const c = await contractBought(db, contractId, side);
  if (!c) return { available: false, reason: "unknown contract" };
  const [spec, market, risk, versions] = await Promise.all([
    getSpec(db, c.bought, asOf),
    bookAt(db, c.venue, c.bought, asOf),
    priceRiskAt(db, c.venue, asOf),
    versionsOf(db, c.venue),
  ]);
  if (!spec) return { available: false, reason: "no contract spec in force at as_of" };
  if (!market.book) return { available: false, reason: "no order book at as_of" };
  if (market.book.stale)
    return { available: false, reason: `stale order book: ${market.book.staleReasons.join(", ")}` };
  const book = makeBook(levels(market.book.bids), levels(market.book.asks));
  const bucket = bucketOf(topOfBook(book).spread);
  const fee = spec.spec.trading.feeScheduleRef;
  return estimateCosts({
    venue: c.venue,
    contractId: c.bought,
    side: "buy",
    orderType,
    path,
    size,
    asOf,
    book,
    versions,
    feeType: fee.status === "known" ? fee.value : null,
    priceRisk: risk ? { ...risk[bucket], bucket } : null,
    makerFill:
      orderType === "maker" ? makerFillProbability(await topSeriesAt(db, c.venue, asOf)) : null,
  });
}
