/**
 * Task 027 — the fill engine: one time-ordered pass over what Mantua
 * stored for the contracts (books, trades, status changes, heartbeats,
 * settlements), each order's arrival at the book (placement + latency),
 * GTD expiries, the user's cancels and the end of any wait for a current
 * book. At a single moment, stored data is applied before the orders act
 * on it: data received at t is known at t, and nothing later is ever read
 * (the same pass serves live paper and replay, so replay has no look-ahead).
 * A market that closes expires its working orders; a contract that settles
 * or voids cancels them; a paused market keeps them resting, unfilled.
 * Pure.
 */

import type { ContractStatus } from "../venue-data/model.ts";
import type { Micro } from "../pnl/dec.ts";
import { isWorking, move } from "./lifecycle.ts";
import { onBook, onTrade } from "./resting.ts";
import { cfg, type EngineState, type StoredBook } from "./state.ts";
import { arrive } from "./taker.ts";
import type { WorkingOrder } from "./types.ts";

export type MarketEvent =
  | { kind: "book"; at: number; contractId: string; book: StoredBook }
  | { kind: "trade"; at: number; contractId: string; id: number; price: Micro; size: Micro | null }
  | { kind: "status"; at: number; contractId: string; status: ContractStatus }
  | { kind: "heartbeat"; at: number; staleContractIds: string[] }
  | { kind: "settlement"; at: number; contractId: string; why: string };

export interface RunInput {
  orders: WorkingOrder[];
  /** Stored data received after `from`, at or before `to`. */
  events: MarketEvent[];
  cancels: { orderId: string; at: number; reason: string }[];
  from: number;
  to: number;
}

type Step =
  | { at: number; p: 0; e: MarketEvent }
  | { at: number; p: 1; o: WorkingOrder; why: string }
  | { at: number; p: 2 | 3; o: WorkingOrder };

/** @param s the engine state, as of `from` @param i the orders and what happened next */
export function runEngine(s: EngineState, i: RunInput): void {
  const orders = [...i.orders].sort((a, b) => a.placedAt - b.placedAt || a.id.localeCompare(b.id));
  const byId = new Map(orders.map((o) => [o.id, o]));
  const lat = (o: WorkingOrder) => cfg(s, o).latencyMs;
  const deadline = (o: WorkingOrder) => o.placedAt + lat(o) + cfg(s, o).staleWaitMs;
  const steps: Step[] = [
    ...i.events.map((e) => ({ at: e.at, p: 0 as const, e })),
    ...i.cancels.flatMap((c) => {
      const o = byId.get(c.orderId);
      return o ? [{ at: c.at, p: 1 as const, o, why: c.reason }] : [];
    }),
    ...orders
      .filter((o) => !o.arrived)
      .map((o) => ({ at: Math.max(o.placedAt + lat(o), i.from), p: 2 as const, o })),
    ...orders
      .filter((o) => o.tif === "GTD" && o.expiresAt !== null)
      .map((o) => ({ at: o.expiresAt ?? 0, p: 3 as const, o })),
  ].filter((x) => x.at <= i.to);
  steps.sort((a, b) => a.at - b.at || a.p - b.p);
  const waiting = new Set<WorkingOrder>();
  const on = (contractId: string) =>
    orders.filter((o) => o.contractId === contractId && isWorking(o.state));
  const retry = (t: number, contractId: string | null) => {
    for (const o of [...waiting])
      if ((contractId === null || o.contractId === contractId) && isWorking(o.state))
        if (arrive(s, o, t, deadline(o)) === "done") waiting.delete(o);
  };
  for (let k = 0; k < steps.length; k++) {
    const x = steps[k];
    if (x.p === 0) {
      const e = x.e;
      if (e.kind === "heartbeat") {
        s.heartbeat = { at: e.at, staleContractIds: e.staleContractIds };
        retry(e.at, null);
        continue;
      }
      const m = s.markets.get(e.contractId) ?? { book: null, status: null };
      s.markets.set(e.contractId, m);
      if (e.kind === "book") {
        m.book = e.book;
        retry(e.at, e.contractId);
        for (const o of on(e.contractId)) if (o.arrived) onBook(s, o, e.at);
      } else if (e.kind === "trade") {
        for (const o of on(e.contractId)) if (o.arrived) onTrade(s, o, e);
      } else if (e.kind === "status") {
        m.status = e.status;
        if (e.status === "closed" || e.status === "settled")
          for (const o of on(e.contractId))
            end(s, o, "expired", e.at, "the market closed", waiting);
      } else for (const o of on(e.contractId)) end(s, o, "cancelled", e.at, e.why, waiting);
    } else if (!isWorking(x.o.state)) continue;
    else if (x.p === 1) end(s, x.o, "cancelled", x.at, x.why, waiting);
    else if (x.p === 3) end(s, x.o, "expired", x.at, "GTD expiry", waiting);
    else if (!x.o.arrived && arrive(s, x.o, x.at, deadline(x.o)) === "wait") {
      waiting.add(x.o);
      const d = deadline(x.o);
      if (d <= i.to) {
        const at = steps.findIndex((y, j) => j > k && (y.at > d || (y.at === d && y.p > 2)));
        steps.splice(at === -1 ? steps.length : at, 0, { at: d, p: 2, o: x.o });
      }
    }
  }
}

function end(
  s: EngineState,
  o: WorkingOrder,
  state: "cancelled" | "expired",
  at: number,
  why: string,
  waiting: Set<WorkingOrder>,
): void {
  waiting.delete(o);
  o.arrived = true;
  s.transitions.push(move(o, state, at, why));
}
