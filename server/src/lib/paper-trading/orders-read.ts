/**
 * Task 027 — reading paper orders back: the orders of a mode still
 * working (their latest state, what has filled, whether they rest), the
 * owner's cancel requests in a window, each order's fill count, and the
 * earlier fills that still weigh on own impact. Read-only.
 */

import { and, asc, eq, gt, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import {
  simCancelRequests,
  simFills,
  simOrderEvents,
  simOrderRests,
  simOrders,
} from "../../db/schema/paper-trading.ts";
import { micro, ZERO, type Micro } from "../pnl/dec.ts";
import { emptyImpact, type Impact } from "./impact.ts";
import { isWorking } from "./lifecycle.ts";
import { leftToSpend, reserveOf, spentBy } from "./outstanding.ts";
import type { Mode, OrderKind, OrderState, TimeInForce, WorkingOrder } from "./types.ts";

type Row = typeof simOrders.$inferSelect;

/** @returns the order rows of a mode by id, with their latest state, filled quantity and rest */
export async function ordersOf(db: DB, mode: Mode, ids: readonly number[] | null = null) {
  const o = simOrders;
  const rows = await db
    .select()
    .from(o)
    .where(ids === null ? eq(o.mode, mode) : and(eq(o.mode, mode), inArray(o.id, [...ids])))
    .orderBy(asc(o.placedAt), asc(o.id));
  if (rows.length === 0) return [];
  const all = rows.map((r) => r.id);
  const events = await db
    .select()
    .from(simOrderEvents)
    .where(inArray(simOrderEvents.orderId, all))
    .orderBy(asc(simOrderEvents.id));
  const rests = await db.select().from(simOrderRests).where(inArray(simOrderRests.orderId, all));
  const spent = await spentBy(db, all);
  return rows.map((r) => {
    const last = events.filter((e) => e.orderId === r.id).at(-1);
    const rest = rests.find((x) => x.orderId === r.id) ?? null;
    return {
      row: r,
      order: toWorking(
        r,
        (last?.state ?? "new") as OrderState,
        last?.filled ?? "0",
        rest,
        spent.get(r.id) ?? ZERO,
      ),
    };
  });
}

/** A ten-thousandth of a dollar: the parts of an order round on their own. */
const ROUNDING = 100n;
/** What is left of a buy's reserve for the part not yet filled. */
function budgetOf(
  r: { checks: unknown; quantity: string },
  filled: string,
  spent: Micro,
): Micro | null {
  const reserve = reserveOf(r.checks);
  const quantity = micro(r.quantity);
  if (reserve === null || quantity <= ZERO) return null;
  const left = leftToSpend(reserve, micro(filled), quantity, spent);
  return left > ZERO ? left + ROUNDING : ZERO;
}

function toWorking(
  r: Row,
  state: OrderState,
  filled: string,
  rest: { queueAhead: string } | null,
  spent: Micro,
): WorkingOrder {
  return {
    id: String(r.id),
    accountId: r.accountId,
    contractId: r.contractId,
    side: r.side as "buy" | "sell",
    kind: r.kind as OrderKind,
    quantity: micro(r.quantity),
    limitPrice: r.limitPrice === null ? null : micro(r.limitPrice),
    tif: r.tif as TimeInForce,
    expiresAt: r.expiresAt?.getTime() ?? null,
    links: r.links as WorkingOrder["links"],
    venue: r.venue,
    mode: r.mode as Mode,
    placedAt: r.placedAt.getTime(),
    settingsVersion: r.settingsVersion,
    state,
    filled: micro(filled),
    arrived: rest !== null,
    queueAhead: rest === null ? null : micro(rest.queueAhead),
    previewId: r.previewId,
    ...(r.side === "buy" ? { budget: budgetOf(r, filled, spent) } : {}),
  };
}

/** The orders of a mode that can still fill. */
export async function workingOrders(db: DB, mode: Mode) {
  return (await ordersOf(db, mode)).filter((x) => isWorking(x.order.state));
}

/** The owner's cancel requests for some orders, made in (from, to]. */
export async function cancelsIn(db: DB, ids: readonly string[], from: number, to: number) {
  if (ids.length === 0) return [];
  const c = simCancelRequests;
  const rows = await db
    .select()
    .from(c)
    .where(and(inArray(c.orderId, ids.map(Number)), lte(c.at, new Date(to))))
    .orderBy(asc(c.at), asc(c.id));
  return rows.map((r) => ({
    orderId: String(r.orderId),
    at: Math.max(r.at.getTime(), from),
    reason: r.reason,
  }));
}

/** How many fills each order already has (the next fill's number follows). */
export async function fillCounts(db: DB, ids: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({ orderId: simFills.orderId })
    .from(simFills)
    .where(inArray(simFills.orderId, ids.map(Number)));
  for (const r of rows) out.set(String(r.orderId), (out.get(String(r.orderId)) ?? 0) + 1);
  return out;
}

/**
 * Own impact as of t: the depth and trade volume that a mode's fills in the window before t took.
 * @param db the Drizzle client
 * @param mode live paper or replay (never both)
 * @param windowMs the settings' impact window
 * @param t the run's start
 */
export async function impactAt(db: DB, mode: Mode, windowMs: number, t: number): Promise<Impact> {
  const f = simFills;
  const rows = await db
    .select()
    .from(f)
    .where(and(eq(f.mode, mode), gt(f.at, new Date(t - windowMs)), lte(f.at, new Date(t))));
  const i = emptyImpact(windowMs);
  for (const r of rows) {
    const q = micro(r.quantity);
    if (r.tookSide && r.tookPrice !== null)
      i.taken.push({
        contractId: r.contractId,
        side: r.tookSide as "ask" | "bid",
        price: micro(r.tookPrice),
        quantity: q,
        at: r.at.getTime(),
      });
    if (r.tradeId !== null) i.claimed.set(r.tradeId, (i.claimed.get(r.tradeId) ?? ZERO) + q);
  }
  return i;
}
