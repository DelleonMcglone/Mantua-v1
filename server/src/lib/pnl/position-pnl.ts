/**
 * Task 023 — the P&L of one position at a time.
 *
 *   realized    a sale: proceeds − the cost of the lots closed − fees on
 *               both sides. A settlement: the payout − cost − fees. A
 *               void: the refund − cost − fees, less fee refunds; voids
 *               are reported apart.
 *   unrealized  what is still held: exit value − cost basis (the
 *               default), and mid value − cost basis beside it. A stale
 *               mark gives a stale figure from the last good value, with
 *               its time; with no value at all there is no figure.
 *   pending     the market has closed and not paid: the expected payout −
 *               cost basis, labeled pending, in neither of the above.
 *
 * Every figure carries its breakdown (`parts.ts`). Exact micro-units.
 */

import type { LastExit, Mark } from "../ledger/mark.ts";
import type { LedgerEvent } from "../ledger/types.ts";
import { micro, mul, sum, ZERO, type Micro } from "./dec.ts";
import { lotsAt, type Close, type LotMethod } from "./lots.ts";
import { addAll, NONE, parts, type Parts } from "./parts.ts";

export interface PositionInput {
  /** One account's events for one contract. */
  events: readonly LedgerEvent[];
  asOf: number;
  method: LotMethod;
  /** The position's mark at as_of (Task 022), when it is held. */
  mark: Mark | null;
  /** Whether the market has closed and not yet paid (Task 013). */
  pendingSettlement: boolean;
  /** What one contract is expected to pay, from the official result and the spec; null when unknown. */
  expectedPayout: number | null;
  /** What the venue paid for one contract, when that was stored by as_of, booked or not. */
  storedPayout?: number | undefined;
  /** When its mark has no exit value or is the settlement payout: the last one it had, and the most it can be worth (`lastExitAt`). */
  lastExit?: LastExit | undefined;
  /** The decision-time mid of each linked Task 020 call, by call id. */
  decisionMid: ReadonlyMap<number, number>;
}
type Portion = { quantity: Micro; cost: Micro; links: LedgerEvent["links"] };

/** What a quantity cost above the decision-time mid, where its fill is linked to a call. */
export function execution(lots: readonly Portion[], mids: ReadonlyMap<number, number>): Micro {
  return sum(
    lots.map((l) => {
      const mid = l.links?.callId === undefined ? undefined : mids.get(l.links.callId);
      return mid === undefined ? ZERO : l.cost - mul(micro(mid), l.quantity);
    }),
  );
}

const closeParts = (c: Close, mids: ReadonlyMap<number, number>): Parts =>
  parts(c.proceeds, c.cost, c.feesOpen + c.feesClose, execution(c.lots, mids));

/** @param i the position's events, mark and settings at as_of */
export function positionPnl(i: PositionInput) {
  const l = lotsAt(i.events, i.asOf, i.method);
  const realized = l.closes.map((c) => ({ ...c, parts: closeParts(c, i.decisionMid) }));
  const of = (kind: Close["kind"]) =>
    addAll(realized.filter((c) => c.kind === kind).map((c) => c.parts));
  const quantity = sum(l.lots.map((x) => x.quantity));
  const cost = sum(l.lots.map((x) => x.cost));
  const fees = sum(l.lots.map((x) => x.fees));
  const exec = execution(l.lots, i.decisionMid);
  const held = quantity > 0n;
  const pending = held && i.pendingSettlement;
  const live = held && !pending ? i.mark : null;
  const v = live?.current ?? live?.lastGood ?? null;
  const due = pending && i.expectedPayout !== null ? mul(micro(i.expectedPayout), quantity) : null;
  const exitFee = micro(v?.exitFee);
  const exit = v?.exitValue === null || !v ? null : micro(v.exitValue);
  const mid = v?.midValue === null || !v ? null : micro(v.midValue);
  /** Held and carried at cost: waiting to be paid, or with no exit value. */
  const atCost = held && (pending || exit === null);
  const marked = (i.mark?.current ?? i.mark?.lastGood)?.exitValue ?? null;
  /** What the market last showed, from a mark's value where it has one. */
  const lastPriced = (value: number | null): Micro => {
    const last = value ?? i.lastExit?.value ?? null;
    const most = value === null ? (i.lastExit?.atMost ?? null) : null;
    const v = last === null ? cost + fees : micro(last);
    return most !== null && micro(most) < v ? micro(most) : v;
  };
  const shown = lastPriced(marked);
  const worth = due !== null && due < shown ? due : shown;
  const priced = lastPriced(i.mark?.basis === "settlement payout" ? null : marked);
  /** The unrealized P&L that equity reflects: zero when the holding is carried at cost. */
  const carried =
    !held || pending || exit === null ? NONE : parts(exit + exitFee, cost, fees + exitFee, exec);
  /** What the venue's stored payout pays for the holding, from the moment it was stored. */
  const paid = held && i.storedPayout !== undefined ? mul(micro(i.storedPayout), quantity) : null;
  const least = (a: Micro, b: Micro | null): Micro => (b !== null && b < a ? b : a);
  /**
   * What the holding is worth to the loss limits, less what the P&L counts of
   * it. A stored payout counts from the moment it was stored: the ledger books
   * it later but dates it then. Until then a holding carried at cost counts for
   * what the market last showed, and never for more than it cost: a gain that
   * nobody can sell and nobody has paid is not unrealized P&L, so it offsets
   * no loss. A period starts from these values, all known at as_of.
   */
  const limitBase = (value: Micro): Micro => value - cost - fees - carried.total;
  const atMarket = least(priced, cost + fees);
  return {
    method: i.method,
    asOf: i.asOf,
    short: l.short,
    lots: l.lots,
    realizedEvents: realized,
    realized: {
      closes: of("close"),
      settlements: of("settlement"),
      /** Reported apart from sales and settlements. */
      voids: of("void"),
      all: addAll(realized.map((c) => c.parts)),
    },
    open: { quantity, cost, fees, basis: cost + fees },
    unrealized: {
      /** Exit value − cost basis: the exit fee is a fee, the rest is trading result. */
      exit: exit === null ? null : parts(exit + exitFee, cost, fees + exitFee, exec),
      mid: mid === null ? null : parts(mid, cost, fees, exec),
      stale: held && !pending && !live?.current,
      staleReasons: live?.staleReasons ?? [],
      /** The time of the value used; null when there is none. */
      markAt: v?.at ?? null,
    },
    pending: {
      is: pending,
      expectedPayout: pending ? i.expectedPayout : null,
      parts:
        pending && i.expectedPayout !== null
          ? parts(mul(micro(i.expectedPayout), quantity), cost, fees, exec)
          : null,
    },
    /**
     * Carried at cost: what it is worth above that, for the drawdown. Its last
     * exit value (its cost with none), or what it is offered at or expected to
     * pay when that is less.
     */
    uncounted: atCost ? worth - cost - fees : ZERO,
    /** For the loss limits, in a period that starts at as_of. */
    limitAtStart: paid !== null ? limitBase(paid) : atCost ? limitBase(atMarket) : ZERO,
    /**
     * And in one that ends at as_of: also what a losing result is expected to
     * pay. When a result was learned is not stored, so a period cannot start
     * from it; a loss known from the score alone counts again in each period
     * that begins before the payout is stored.
     */
    limitAtEnd: paid !== null ? limitBase(paid) : atCost ? limitBase(least(atMarket, due)) : ZERO,
    /** What the holding counts for in equity: its exit value; its cost basis when pending or unmarked. */
    equityValue: !held ? ZERO : exit !== null && !pending ? exit : cost + fees,
    carried,
  };
}
export type PositionPnl = ReturnType<typeof positionPnl>;
