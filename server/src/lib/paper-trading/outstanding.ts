/**
 * Buy orders that can still fill, as the exposure limits count them: the
 * contracts not yet filled, at the most they can cost (the order's reserve,
 * taker fee included, for the part that is left). What has filled is in the
 * ledger and is not counted here. A cancel request changes nothing until
 * the engine applies it: until then the order can still fill.
 *
 * When an order's remaining cost cannot be known, the answer is a reason,
 * not a guess, and nothing may be sized or placed on it. Read-only.
 */

import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simOrderEvents, simOrders } from "../../db/schema/paper-trading.ts";
import { ledgerEvents } from "../../db/schema/portfolio-ledger.ts";
import { micro, num, share, text, ZERO, type Micro } from "../pnl/dec.ts";
import { isFinal, isWorking } from "./lifecycle.ts";
import type { OrderState } from "./types.ts";

export interface OutstandingBuy {
  orderId: string;
  accountId: string;
  contractId: string;
  /** Contracts that can still fill. */
  contracts: number;
  /** The most they can cost, fees included, in the account's currency. */
  cost: number;
}
export type Outstanding = { ok: true; orders: OutstandingBuy[] } | { ok: false; reason: string };

export interface BuyRow {
  id: string;
  accountId: string;
  contractId: string;
  quantity: Micro;
  /** The reserve recorded at placement; null when it is missing or unreadable. */
  reserve: Micro | null;
  /** The latest state; null when the order has none. */
  state: string | null;
  /** Filled by the order log, and by the ledger. */
  filled: Micro;
  inLedger: Micro;
}

/** The outstanding part of each buy, or why it cannot be determined. Pure. */
export function outstandingOf(rows: readonly BuyRow[]): Outstanding {
  const orders: OutstandingBuy[] = [];
  const no = (r: BuyRow, why: string): Outstanding => ({
    ok: false,
    reason: `the outstanding exposure of paper order ${r.id} cannot be determined: ${why}`,
  });
  for (const r of rows) {
    const state = r.state as OrderState | null;
    // "new" was never accepted, so the engine never works it
    if (state === "new" || (state !== null && isFinal(state))) continue;
    if (state === null || !isWorking(state)) return no(r, `its state is ${r.state ?? "missing"}`);
    if (r.reserve === null || r.reserve <= ZERO) return no(r, "it has no recorded reserve");
    if (r.filled < ZERO || r.filled >= r.quantity)
      return no(r, `it is working with ${text(r.filled)} of ${text(r.quantity)} filled`);
    if (r.filled !== r.inLedger)
      return no(r, `it has ${text(r.filled)} filled but the ledger holds ${text(r.inLedger)}`);
    const left = r.quantity - r.filled;
    orders.push({
      orderId: r.id,
      accountId: r.accountId,
      contractId: r.contractId,
      contracts: num(left),
      cost: num(share(r.reserve, left, r.quantity)),
    });
  }
  return { ok: true, orders };
}

/** The reserve recorded with an order's checks, or null when it is missing or not an amount. */
export function reserveOf(checks: unknown): Micro | null {
  const r = (checks as { reserve?: unknown } | null)?.reserve;
  return typeof r === "string" && /^\d+(\.\d+)?$/.test(r) ? micro(r) : null;
}

/**
 * The paper buys outstanding as of a time.
 * @param db the Drizzle client; call it in the same transaction as the ledger reads it is added to
 * @param asOf unix ms: orders placed, and state changes made, at or before it
 * @param before only orders recorded before this order id (the audit's view at an order's placement)
 */
export async function outstandingBuys(
  db: DB,
  asOf: number,
  before: number | null = null,
): Promise<Outstanding> {
  const o = simOrders;
  const at = new Date(asOf);
  const rows = await db
    .select()
    .from(o)
    .where(
      and(eq(o.side, "buy"), lte(o.placedAt, at), before === null ? undefined : lt(o.id, before)),
    )
    .orderBy(asc(o.id));
  if (rows.length === 0) return { ok: true, orders: [] };
  const events = await db
    .select()
    .from(simOrderEvents)
    .where(
      and(
        inArray(
          simOrderEvents.orderId,
          rows.map((r) => r.id),
        ),
        lte(simOrderEvents.at, at),
      ),
    )
    .orderBy(asc(simOrderEvents.id));
  const last = new Map(events.map((e) => [e.orderId, e]));
  const working = rows.filter((r) => {
    const s = last.get(r.id)?.state;
    return s === undefined || !(s === "new" || isFinal(s as OrderState));
  });
  if (working.length === 0) return { ok: true, orders: [] };
  const orderId = sql<string>`${ledgerEvents.links}->'paper'->>'orderId'`;
  const ledger = await db
    .select({ id: orderId, quantity: sql<string>`sum(${ledgerEvents.quantity})` })
    .from(ledgerEvents)
    .where(
      and(
        eq(ledgerEvents.type, "fill"),
        eq(ledgerEvents.source, "paper"),
        lte(ledgerEvents.venueTime, at),
        inArray(
          orderId,
          working.map((r) => String(r.id)),
        ),
      ),
    )
    .groupBy(orderId);
  const inLedger = new Map(ledger.map((r) => [r.id, micro(r.quantity)]));
  return outstandingOf(
    working.map((r) => ({
      id: String(r.id),
      accountId: r.accountId,
      contractId: r.contractId,
      quantity: micro(r.quantity),
      reserve: reserveOf(r.checks),
      state: last.get(r.id)?.state ?? null,
      filled: micro(last.get(r.id)?.filled ?? "0"),
      inLedger: inLedger.get(String(r.id)) ?? ZERO,
    })),
  );
}
