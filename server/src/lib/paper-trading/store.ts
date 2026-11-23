/**
 * Task 027 — writing the paper engine's records (migration 0052): orders
 * with their checks, state changes, rests, the owner's cancel requests,
 * fills and engine runs. Every table is insert-only. Money and positions
 * go to the Task 022 ledger through `appendEvents`, never here.
 */

import type { DB } from "../../db/client.ts";
import {
  simCancelRequests,
  simFills,
  simOrderEvents,
  simOrderRests,
  simOrders,
} from "../../db/schema/paper-trading.ts";
import { text, type Micro } from "../pnl/dec.ts";
import type { Mode, Order, SimFill, Transition } from "./types.ts";

const ts = (t: number | null): Date | null => (t === null ? null : new Date(t));
const dec = (m: Micro | null): string | null => (m === null ? null : text(m));

/**
 * @param db the Drizzle client
 * @param o the order as placed (no id yet)
 * @param extra the pre-trade checks, predicted costs, decision mid and liquidity label at placement
 * @returns the order's id
 */
export async function insertOrder(
  db: DB,
  o: Omit<Order, "id">,
  extra: {
    checks: unknown;
    predictedCosts: unknown;
    decisionMid: Micro | null;
    label: string | null;
  },
): Promise<string> {
  const rows = await db
    .insert(simOrders)
    .values({
      accountId: o.accountId,
      mode: o.mode,
      venue: o.venue,
      contractId: o.contractId,
      side: o.side,
      kind: o.kind,
      quantity: text(o.quantity),
      limitPrice: dec(o.limitPrice),
      tif: o.tif,
      expiresAt: ts(o.expiresAt),
      placedAt: new Date(o.placedAt),
      settingsVersion: o.settingsVersion,
      links: o.links,
      checks: extra.checks,
      predictedCosts: extra.predictedCosts,
      decisionMid: dec(extra.decisionMid),
      liquidityLabel: extra.label,
      previewId: o.previewId,
    })
    .returning({ id: simOrders.id });
  return String(rows[0].id);
}

/** Record state changes, in order. */
export async function appendTransitions(db: DB, xs: readonly Transition[]): Promise<void> {
  if (xs.length === 0) return;
  await db.insert(simOrderEvents).values(
    xs.map((x) => ({
      orderId: Number(x.orderId),
      at: new Date(x.at),
      state: x.state,
      reason: x.reason,
      filled: text(x.filled),
    })),
  );
}

/** Record orders that began resting at their limit. */
export async function insertRests(
  db: DB,
  xs: readonly { orderId: string; at: number; queueAhead: Micro }[],
): Promise<void> {
  if (xs.length === 0) return;
  await db.insert(simOrderRests).values(
    xs.map((x) => ({
      orderId: Number(x.orderId),
      at: new Date(x.at),
      queueAhead: text(x.queueAhead),
    })),
  );
}

/** The owner's request to cancel a working order; the engine applies it at its time. */
export async function requestCancel(
  db: DB,
  orderId: string,
  at: number,
  reason: string,
): Promise<void> {
  await db.insert(simCancelRequests).values({ orderId: Number(orderId), at: new Date(at), reason });
}

export interface FillRow {
  fill: SimFill;
  seq: number;
  mode: Mode;
  settingsVersion: number;
  took: { side: "ask" | "bid"; price: Micro } | null;
  costCheck: unknown;
}

/** Record simulated fills. */
export async function insertFills(db: DB, xs: readonly FillRow[]): Promise<void> {
  if (xs.length === 0) return;
  await db.insert(simFills).values(
    xs.map(({ fill: f, ...x }) => ({
      orderId: Number(f.orderId),
      seq: x.seq,
      accountId: f.accountId,
      mode: x.mode,
      contractId: f.contractId,
      side: f.side,
      at: new Date(f.at),
      price: text(f.price),
      quantity: text(f.quantity),
      liquidity: f.liquidity,
      rule: f.rule,
      fee: text(f.fee),
      feeVersion: f.feeVersion,
      bookReceivedAt: ts(f.bookReceivedAt),
      tradeId: f.tradeId,
      tookSide: x.took?.side ?? null,
      tookPrice: dec(x.took?.price ?? null),
      costCheck: x.costCheck,
      settingsVersion: x.settingsVersion,
    })),
  );
}
