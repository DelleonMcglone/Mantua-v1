/**
 * Task 022 — positions derived from the ledger, per account and contract.
 *
 *   quantity    buys add; sells, settlements and voids (a refund with a
 *               quantity) take away
 *   status      held: open, or "pending settlement" once its market has
 *               closed and not yet paid. Not held: settled, voided, or
 *               "closed" (sold out before settlement), by its last close
 *   openedAt    when the current open quantity was first opened
 *   bought      the open quantity by day bought, for limits on what a day or a
 *               week commits: adding to an old position is new money
 *
 * Cost basis, average cost and realized P&L are not computed here. They
 * are Task 023's lots (`pnl/cost-basis.ts`) under the owner's lot method:
 * one definition, so a position shows the same figures here as in the
 * P&L (Stage 2 gate finding F3-2, 2026-11-23). Until then this file kept
 * its own float average cost.
 *
 * An event and the event that reverses it cancel each other. Pure.
 */

import { positionCost } from "../pnl/cost-basis.ts";
import { micro, num, share, ZERO, type Micro } from "../pnl/dec.ts";
import { effective, lotsAt, type LotMethod } from "../pnl/lots.ts";
import type { LedgerEvent, LedgerPosition } from "./types.ts";

const STATUS = { close: "closed", settlement: "settled", void: "voided" } as const;
const isPosition = (e: LedgerEvent): boolean =>
  e.contractId !== null && e.type !== "deposit" && e.type !== "withdrawal";

/** The net quantity, and when and with which links it was last opened from nothing. */
function quantityOf(events: readonly LedgerEvent[]) {
  let quantity = ZERO;
  let openedAt: number | null = null;
  let links: LedgerEvent["links"] = null;
  for (const e of events) {
    const q = micro(e.quantity);
    if (e.type === "fill" && e.side === "buy") {
      if (quantity <= 0n && q > 0n) [openedAt, links] = [e.venueTime, e.links];
      quantity += q;
    } else if (
      e.type === "fill" ||
      e.type === "settlement" ||
      (e.type === "refund" && e.quantity !== null)
    )
      quantity -= q;
  }
  return { quantity, openedAt, links };
}

const DAY = 86_400_000;

/**
 * The open quantity by the UTC day it was bought, first in first out, dated by the day's last buy.
 * Under FIFO each part has its own lots' cost; otherwise its share of the basis.
 */
function boughtOf(events: readonly LedgerEvent[], t: number, method: LotMethod, basis: Micro) {
  const days = new Map<number, { at: number; quantity: Micro; cost: Micro }>();
  let all = ZERO;
  for (const l of lotsAt(events, t, "fifo").lots) {
    const day = Math.floor(l.openedAt / DAY);
    const d = days.get(day) ?? { at: 0, quantity: ZERO, cost: ZERO };
    days.set(day, {
      at: Math.max(d.at, l.openedAt),
      quantity: d.quantity + l.quantity,
      cost: d.cost + l.cost + l.fees,
    });
    all += l.quantity;
  }
  return [...days.values()].map((d) => ({
    at: d.at,
    quantity: num(d.quantity),
    cost: num(method === "fifo" ? d.cost : share(basis, d.quantity, all)),
  }));
}

/**
 * @param events one account's events
 * @param t the time to derive at (unix ms)
 * @param closed contracts whose market has closed and awaits settlement at t (Task 013)
 * @param method the lot method in force (`lotMethodAt`); FIFO, the settings default, when not given
 * @returns every position the account has had, open or closed, by contract
 */
export function positionsAt(
  events: readonly LedgerEvent[],
  t: number,
  closed: ReadonlySet<string> = new Set(),
  method: LotMethod = "fifo",
): LedgerPosition[] {
  const live = effective(events, t).filter(isPosition);
  const ids = [...new Set(live.map((e) => e.contractId ?? ""))];
  return ids.map((id) => {
    const mine = live.filter((e) => e.contractId === id);
    // every id came from an event, so the contract has one
    const [first] = mine;
    const q = quantityOf(mine);
    const cost = positionCost(mine, t, method);
    const held = q.quantity > 0n;
    return {
      accountId: first.accountId,
      venue: first.venue,
      contractId: id,
      side: "long",
      quantity: num(q.quantity),
      averageCost: held && cost.averageCost !== null ? num(cost.averageCost) : null,
      costBasis: held ? num(cost.basis) : 0,
      lotMethod: method,
      openedAt: held ? q.openedAt : null,
      bought: held ? boughtOf(mine, t, method, cost.basis) : [],
      status: held
        ? closed.has(id)
          ? "pending settlement"
          : "open"
        : STATUS[cost.lastClose ?? "close"],
      realized: num(cost.realized),
      inconsistent: q.quantity < 0n || cost.short,
      links: q.links,
    };
  });
}

/** The positions still held (open or awaiting settlement). */
export const held = (ps: readonly LedgerPosition[]): LedgerPosition[] =>
  ps.filter((p) => p.quantity > 0);
