/**
 * Buy orders that can still fill, as the exposure limits count them: the
 * contracts not yet filled, at the most they can cost (`leftToSpend`). What has filled is in the
 * ledger and is not counted here. A cancel request changes nothing until
 * the engine applies it: until then the order can still fill. An order that
 * has ended but filled more than the ledger holds (a run stopped halfway,
 * before runs were saved whole) counts for the missing part until its
 * contract settles.
 *
 * When an order's remaining cost cannot be known, the answer is a reason,
 * not a guess, and nothing may be sized or placed on it. The reason names
 * the order; cancelling it, and the next engine run, ends it. Read-only.
 */

import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simFills, simOrderEvents, simOrders } from "../../db/schema/paper-trading.ts";
import { ledgerEvents } from "../../db/schema/portfolio-ledger.ts";
import { micro, num, share, text, ZERO, type Micro } from "../pnl/dec.ts";
import { isFinal, isWorking } from "./lifecycle.ts";
import { settlementsAt } from "./market-read.ts";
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
  /** The latest state; null when the order has none: it was never accepted. */
  state: string | null;
  /** What its fills have cost, fees included. */
  spent: Micro;
  /** Filled by the order log, and by the ledger. */
  filled: Micro;
  inLedger: Micro;
  /** Whether the contract has settled. */
  settled: boolean;
}

/**
 * The most a buy can still spend, taker fee included: its reserve's share for the contracts left,
 * and never more than the reserve less what its fills cost. The engine holds the order to the same.
 */
export function leftToSpend(reserve: Micro, filled: Micro, quantity: Micro, spent: Micro): Micro {
  const part = share(reserve, quantity - filled, quantity);
  const rest = reserve - spent;
  if (rest <= ZERO) return ZERO;
  return rest < part ? rest : part;
}

/** What each order's fills cost by a time, fees included, by order id. */
export async function spentBy(db: DB, ids: readonly number[], asOf: number | null = null) {
  if (ids.length === 0) return new Map<number, Micro>();
  const f = simFills;
  const rows = await db
    .select({
      id: f.orderId,
      spent: sql<string>`round(sum(${f.price} * ${f.quantity} + ${f.fee}), 6)::text`,
    })
    .from(f)
    .where(and(inArray(f.orderId, [...ids]), asOf === null ? undefined : lte(f.at, new Date(asOf))))
    .groupBy(f.orderId);
  return new Map(rows.map((r) => [r.id, micro(r.spent)]));
}

/** The outstanding part of each buy, or why it cannot be determined. Pure. */
export function outstandingOf(rows: readonly BuyRow[]): Outstanding {
  const orders: OutstandingBuy[] = [];
  const no = (r: BuyRow, why: string): Outstanding => ({
    ok: false,
    reason: `the outstanding exposure of paper order ${r.id} cannot be determined: ${why}`,
  });
  const add = (r: BuyRow, contracts: Micro, cost: Micro) => {
    orders.push({
      orderId: r.id,
      accountId: r.accountId,
      contractId: r.contractId,
      contracts: num(contracts),
      cost: num(cost),
    });
  };
  for (const r of rows) {
    const state = r.state as OrderState | null;
    // never accepted, so the engine never works it
    if (state === null || state === "new") continue;
    const ended = isFinal(state);
    if (!ended && !isWorking(state)) return no(r, `its state is ${state}`);
    const missing = r.filled - r.inLedger;
    if (ended && (missing <= ZERO || r.settled)) continue;
    if (r.reserve === null || r.reserve <= ZERO)
      return no(
        r,
        ended
          ? "it ended with fills the ledger does not hold and no recorded reserve, until its contract settles"
          : "it has no recorded reserve",
      );
    if (ended) {
      add(r, missing, share(r.reserve, missing, r.quantity));
      continue;
    }
    if (r.filled < ZERO || r.filled >= r.quantity)
      return no(r, `it is working with ${text(r.filled)} of ${text(r.quantity)} filled`);
    if (r.filled !== r.inLedger)
      return no(r, `it has ${text(r.filled)} filled but the ledger holds ${text(r.inLedger)}`);
    add(r, r.quantity - r.filled, leftToSpend(r.reserve, r.filled, r.quantity, r.spent));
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
  // working, or ended with something filled: the only ones that can count
  const counted = rows.filter((r) => {
    const e = last.get(r.id);
    return e && (!isFinal(e.state as OrderState) || micro(e.filled) > ZERO);
  });
  if (counted.length === 0) return { ok: true, orders: [] };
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
          counted.map((r) => String(r.id)),
        ),
      ),
    )
    .groupBy(orderId);
  const inLedger = new Map(ledger.map((r) => [r.id, micro(r.quantity)]));
  const spent = await spentBy(
    db,
    counted.map((r) => r.id),
    asOf,
  );
  const settled = await settlementsAt(db, [...new Set(counted.map((r) => r.contractId))], asOf);
  return outstandingOf(
    counted.map((r) => ({
      id: String(r.id),
      accountId: r.accountId,
      contractId: r.contractId,
      quantity: micro(r.quantity),
      reserve: reserveOf(r.checks),
      state: last.get(r.id)?.state ?? null,
      spent: spent.get(r.id) ?? ZERO,
      filled: micro(last.get(r.id)?.filled ?? "0"),
      inLedger: inLedger.get(String(r.id)) ?? ZERO,
      settled: settled.has(r.contractId),
    })),
  );
}
