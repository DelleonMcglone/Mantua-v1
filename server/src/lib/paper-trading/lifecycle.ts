/**
 * Task 027 — the order lifecycle:
 *
 *   new → accepted | rejected
 *   accepted → partially_filled | filled | cancelled | expired
 *   partially_filled → partially_filled | filled | cancelled | expired
 *
 * rejected, filled, cancelled and expired are final. Every change is
 * recorded with its time and reason. Pure.
 */

import type { Micro } from "../pnl/dec.ts";
import { TERMINAL, type OrderState, type Transition, type WorkingOrder } from "./types.ts";

const NEXT: Readonly<Record<OrderState, readonly OrderState[]>> = {
  new: ["accepted", "rejected"],
  accepted: ["partially_filled", "filled", "cancelled", "expired"],
  partially_filled: ["partially_filled", "filled", "cancelled", "expired"],
  rejected: [],
  filled: [],
  cancelled: [],
  expired: [],
};

/** @returns whether an order in `from` may move to `to` */
export const canMove = (from: OrderState, to: OrderState): boolean => NEXT[from].includes(to);
export const isFinal = (s: OrderState): boolean => TERMINAL.includes(s);
/** An order that can still fill. */
export const isWorking = (s: OrderState): boolean => s === "accepted" || s === "partially_filled";

/**
 * Move an order, in place, and say so.
 * @param o the order
 * @param to the new state
 * @param at when
 * @param reason why, in plain terms
 * @throws when the move is not allowed
 */
export function move(o: WorkingOrder, to: OrderState, at: number, reason: string): Transition {
  if (!canMove(o.state, to)) throw new Error(`order ${o.id}: ${o.state} cannot become ${to}`);
  o.state = to;
  return { orderId: o.id, at, state: to, reason, filled: o.filled };
}

/**
 * The state after a fill: filled when nothing is left, else partially filled.
 * @param o the order (its `filled` already includes the fill)
 * @param at when
 * @param reason the fill rule, in words
 */
export function afterFill(o: WorkingOrder, at: number, reason: string): Transition {
  return move(o, remaining(o) === 0n ? "filled" : "partially_filled", at, reason);
}

/** Contracts not yet filled. */
export const remaining = (o: { quantity: Micro; filled: Micro }): Micro => o.quantity - o.filled;
