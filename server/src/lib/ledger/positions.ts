/**
 * Task 022 — positions derived from the ledger, per account and contract.
 *
 *   buy         quantity up; cost basis up by what was paid
 *   fee         on a buy (or with no side while a position is open): cost
 *               basis up; on a sell: realized down
 *   sell        quantity down; cost basis down at the average cost;
 *               realized up by the proceeds less that cost
 *   settlement  the position is closed and paid: realized up by the
 *               payout less the remaining cost; status settled
 *   refund      with a quantity, a void: closed at the refund; status
 *               voided. Without one, a fee refund: cost basis down
 *               (realized up once the position is closed)
 *
 * A reversal applies the opposite of the event it reverses. A position
 * whose market has closed and has not yet paid is "pending settlement";
 * one sold out before settlement is "closed".
 * Average cost includes fees. Pure.
 */

import { asOf } from "./events.ts";
import type { LedgerEvent, LedgerPosition } from "./types.ts";

const r6 = (x: number): number => Math.round(x * 1e6) / 1e6 + 0;

/**
 * @param events one account's events
 * @param t the time to derive at (unix ms)
 * @param closed contracts whose market has closed and awaits settlement at t (Task 013)
 * @returns every position the account has had, open or closed, by contract
 */
export function positionsAt(
  events: readonly LedgerEvent[],
  t: number,
  closed: ReadonlySet<string> = new Set(),
): LedgerPosition[] {
  const by = new Map<string, LedgerPosition>();
  for (const e of asOf(events, t)) {
    if (e.contractId === null || e.type === "deposit" || e.type === "withdrawal") continue;
    const p: LedgerPosition = by.get(e.contractId) ?? {
      accountId: e.accountId,
      venue: e.venue,
      contractId: e.contractId,
      side: "long",
      quantity: 0,
      averageCost: null,
      costBasis: 0,
      openedAt: null,
      status: "open",
      realized: 0,
      inconsistent: false,
      links: null,
    };
    by.set(e.contractId, p);
    const sign = e.reverses === null ? 1 : -1;
    const q = (e.quantity ?? 0) * sign;
    const avg = p.quantity > 0 ? p.costBasis / p.quantity : 0;
    if (e.type === "fill" && e.side === "buy") {
      if (p.quantity <= 0 && q > 0) {
        p.openedAt = e.venueTime;
        p.links = e.links;
        p.status = "open";
      }
      p.quantity += q;
      p.costBasis += -e.amount;
    } else if (e.type === "fill") {
      p.quantity -= q;
      p.costBasis -= avg * q;
      p.realized += e.amount - avg * q;
    } else if (e.type === "fee") {
      if (e.side === "sell" || p.quantity <= 0) p.realized += e.amount;
      else p.costBasis += -e.amount;
    } else if (e.type === "settlement" || (e.type === "refund" && e.quantity !== null)) {
      p.realized += e.amount - avg * q;
      p.costBasis -= avg * q;
      p.quantity -= q;
      if (sign === 1) p.status = e.type === "settlement" ? "settled" : "voided";
      else p.status = "open";
    } else if (e.type === "refund") {
      if (p.quantity > 0) p.costBasis -= e.amount;
      else p.realized += e.amount;
    } else p.realized += e.amount;
  }
  return [...by.values()].map((p) => {
    const quantity = r6(p.quantity);
    const live = quantity > 0;
    return {
      ...p,
      quantity,
      costBasis: live ? r6(p.costBasis) : 0,
      averageCost: live ? r6(p.costBasis / quantity) : null,
      realized: r6(p.realized),
      inconsistent: quantity < 0,
      openedAt: live ? p.openedAt : null,
      status: live
        ? closed.has(p.contractId)
          ? "pending settlement"
          : "open"
        : p.status === "open"
          ? "closed"
          : p.status,
    };
  });
}

/** The positions still held (open or awaiting settlement). */
export const held = (ps: readonly LedgerPosition[]): LedgerPosition[] =>
  ps.filter((p) => p.quantity > 0);
