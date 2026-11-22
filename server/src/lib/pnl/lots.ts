/**
 * Task 023 — lot accounting for one position (an account's holding of one
 * contract), from its ledger events.
 *
 *   FIFO          each buy opens a lot; a close takes the oldest lots first
 *   average cost  every buy joins one pooled lot; a close takes its share
 *
 * A fee on a buy joins the most recent buy lot (the pool, under average
 * cost): fee rows follow their fill and carry no other link. A fee on a
 * sell, and a fee refund once nothing is held, join the most recent
 * close. A partial close takes each lot's cost and fees in proportion to
 * the quantity closed, with leftover millionths placed so nothing is lost.
 *
 * An event and the event that reverses it cancel each other. Money is
 * exact (`dec.ts`); cost and proceeds are the ledger's own amounts.
 */

import type { LedgerEvent } from "../ledger/types.ts";
import { allocate, micro, sum, ZERO, type Micro } from "./dec.ts";

export type LotMethod = "fifo" | "average";
export interface Lot {
  /** The ledger event that opened it (the first buy, for the pool). */
  openedBy: number;
  openedAt: number;
  quantity: Micro;
  /** What the remaining quantity cost, before fees. */
  cost: Micro;
  /** Buy fees on the remaining quantity. */
  fees: Micro;
  eventIds: number[];
  /** The Task 020 call and Task 021 thesis linked to the opening fill. */
  links: LedgerEvent["links"];
}
export interface Close {
  kind: "close" | "settlement" | "void";
  eventId: number;
  at: number;
  quantity: Micro;
  /** Cash received: sale proceeds, the payout, or the refund. */
  proceeds: Micro;
  /** Cost of the lots closed, before fees. */
  cost: Micro;
  /** Buy fees of the lots closed. */
  feesOpen: Micro;
  /** Fees on the closing side, less any fee refund. */
  feesClose: Micro;
  lots: { openedBy: number; quantity: Micro; cost: Micro; fees: Micro; links: Lot["links"] }[];
  method: LotMethod;
  eventIds: number[];
}

/** Events at or before a time with reversed pairs removed, in the order they apply. */
export function effective(events: readonly LedgerEvent[], t: number): LedgerEvent[] {
  const live = events.filter((e) => e.venueTime <= t);
  const undone = new Set(live.flatMap((e) => (e.reverses === null ? [] : [e.reverses])));
  return live
    .filter((e) => e.reverses === null && !undone.has(e.id))
    .sort((a, b) => a.venueTime - b.venueTime || a.id - b.id);
}

function take(lots: Lot[], quantity: Micro): Close["lots"] {
  const out: Close["lots"] = [];
  let left = quantity;
  while (left > 0n && lots.length > 0) {
    const lot = lots[0];
    const q = left < lot.quantity ? left : lot.quantity;
    const [cost] = allocate(lot.cost, [q, lot.quantity - q]);
    const [fees] = allocate(lot.fees, [q, lot.quantity - q]);
    out.push({
      openedBy: lot.openedBy,
      quantity: q,
      cost,
      fees,
      links: lot.links,
    });
    lot.quantity -= q;
    lot.cost -= cost;
    lot.fees -= fees;
    if (lot.quantity === 0n) lots.shift();
    left -= q;
  }
  return out;
}

/**
 * @param events one account's events for one contract
 * @param t the time to account at (unix ms)
 * @param method FIFO or average cost
 * @returns the open lots, every close, and whether more was closed than was held
 */
export function lotsAt(events: readonly LedgerEvent[], t: number, method: LotMethod) {
  const lots: Lot[] = [];
  const closes: Close[] = [];
  let short = false;
  for (const e of effective(events, t)) {
    const amount = micro(e.amount);
    const q = micro(e.quantity);
    if (e.type === "fill" && e.side === "buy") {
      const pool = method === "average" ? lots.at(0) : undefined;
      if (pool) {
        pool.quantity += q;
        pool.cost += -amount;
        pool.eventIds.push(e.id);
      } else
        lots.push({
          openedBy: e.id,
          openedAt: e.venueTime,
          quantity: q,
          cost: -amount,
          fees: ZERO,
          eventIds: [e.id],
          links: e.links,
        });
    } else if (
      e.type === "fill" ||
      e.type === "settlement" ||
      (e.type === "refund" && e.quantity !== null)
    ) {
      const taken = take(lots, q);
      if (sum(taken.map((x) => x.quantity)) < q) short = true;
      closes.push({
        kind: e.type === "fill" ? "close" : e.type === "settlement" ? "settlement" : "void",
        eventId: e.id,
        at: e.venueTime,
        quantity: q,
        proceeds: amount,
        cost: sum(taken.map((x) => x.cost)),
        feesOpen: sum(taken.map((x) => x.fees)),
        feesClose: ZERO,
        lots: taken,
        method,
        eventIds: [e.id],
      });
    } else if (e.type === "fee" || e.type === "refund") {
      // a fee is cash out (negative); a fee refund is cash in: both move fees by −amount
      const lot = lots.at(-1);
      const last = closes.at(-1);
      if (lot && (e.side !== "sell" || !last)) {
        lot.fees += -amount;
        lot.eventIds.push(e.id);
      } else if (last) {
        last.feesClose += -amount;
        last.eventIds.push(e.id);
      } else short = true;
    }
  }
  return { method, lots, closes, short };
}
