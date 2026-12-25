/**
 * Task 023 — the P&L of one account at a time, and its equity.
 *
 *   realized    every position's sales, settlements and voids, plus fees
 *               and refunds that belong to no contract (account fees)
 *   unrealized  the held positions that equity carries at their exit
 *               value; the mid figure beside it
 *   pending     positions awaiting settlement, at their expected payout
 *   flows       deposits, withdrawals, transfers between venues and
 *               manual adjustments: money moved, not earned
 *   equity      cash + the exit value of open positions + the cost basis
 *               of positions awaiting settlement (as Task 022 holds them)
 *
 * Cash is the sum of every ledger amount, taken on its own so the tie-out
 * has two independent sides. Exact micro-units; one account, one type.
 */

import { markKey, type LastExit, type Mark, type MarkKey } from "../ledger/mark.ts";
import type { Account, LedgerEvent } from "../ledger/types.ts";
import { micro, sum, ZERO, type Micro } from "./dec.ts";
import { effective, type LotMethod } from "./lots.ts";
import { addAll, parts, type Parts } from "./parts.ts";
import { positionPnl, type PositionPnl } from "./position-pnl.ts";

export interface AccountInput {
  account: Account;
  events: readonly LedgerEvent[];
  asOf: number;
  method: LotMethod;
  /** Each open position's mark, by account and contract (`markKey`). */
  marks: ReadonlyMap<MarkKey, Mark>;
  /** By contract, for the held positions whose mark has no exit value or is the settlement payout. */
  lastExits?: ReadonlyMap<string, LastExit>;
  /** By contract, what the venue paid, for the payouts stored by as_of. */
  storedPayouts?: ReadonlyMap<string, number>;
  /** Contracts whose market has closed and not yet paid at as_of. */
  pending: ReadonlySet<string>;
  /** What one contract is expected to pay, by contract. */
  expectedPayout: ReadonlyMap<string, number>;
  decisionMid: ReadonlyMap<number, number>;
}
/** Money moved in or out: never P&L. */
export const FLOWS = ["deposit", "withdrawal", "transfer", "adjustment"] as const;

/** @param i the account's events, marks and settings at as_of */
export function accountPnl(i: AccountInput) {
  const mine = i.events.filter((e) => e.accountId === i.account.id);
  const live = effective(mine, i.asOf);
  const cash = sum(mine.filter((e) => e.venueTime <= i.asOf).map((e) => micro(e.amount)));
  const flow = (type: (typeof FLOWS)[number]): Micro =>
    sum(live.filter((e) => e.type === type).map((e) => micro(e.amount)));
  const flows = {
    deposits: flow("deposit"),
    withdrawals: -flow("withdrawal"),
    transfers: flow("transfer"),
    adjustments: flow("adjustment"),
    net: sum(FLOWS.map(flow)),
  };
  const loose = live.filter((e) => e.contractId === null && !FLOWS.some((f) => f === e.type));
  // a fee or a fee refund that belongs to no contract is an account fee: all fee, no trading result
  const accountFees = loose.filter((e) => e.type === "fee" || e.type === "refund");
  const unattributed = loose.filter((e) => e.type !== "fee" && e.type !== "refund");
  const account: Parts = parts(ZERO, ZERO, -sum(accountFees.map((e) => micro(e.amount))), ZERO);
  const ids = [...new Set(live.flatMap((e) => e.contractId ?? []))].sort();
  const positions: { contractId: string; pnl: PositionPnl }[] = ids.map((id) => ({
    contractId: id,
    pnl: positionPnl({
      events: mine.filter((e) => e.contractId === id),
      asOf: i.asOf,
      method: i.method,
      mark: i.marks.get(markKey(i.account.id, id)) ?? null,
      lastExit: i.lastExits?.get(id),
      storedPayout: i.storedPayouts?.get(id),
      pendingSettlement: i.pending.has(id),
      expectedPayout: i.expectedPayout.get(id) ?? null,
      decisionMid: i.decisionMid,
    }),
  }));
  const each = (f: (p: PositionPnl) => Parts | null): Parts =>
    addAll(positions.flatMap((p) => f(p.pnl) ?? []));
  const held = positions.filter((p) => p.pnl.open.quantity > 0n);
  const closes = each((p) => p.realized.closes);
  const settlements = each((p) => p.realized.settlements);
  const voids = each((p) => p.realized.voids);
  return {
    accountId: i.account.id,
    accountType: i.account.type,
    venue: i.account.venue,
    currency: i.account.currency,
    asOf: i.asOf,
    method: i.method,
    positions,
    realized: {
      closes,
      settlements,
      voids,
      account,
      all: addAll([closes, settlements, voids, account]),
    },
    unrealized: {
      /** What equity carries: exit marks, the last good one where a mark is stale. */
      exit: each((p) => p.carried),
      mid: each((p) => (p.pending.is ? null : p.unrealized.mid)),
      stale: held.filter((p) => p.pnl.unrealized.stale).map((p) => p.contractId),
      unmarked: held
        .filter((p) => !p.pnl.pending.is && p.pnl.unrealized.exit === null)
        .map((p) => p.contractId),
    },
    pending: {
      parts: each((p) => p.pending.parts),
      contracts: held.filter((p) => p.pnl.pending.is).map((p) => p.contractId),
      unknown: held
        .filter((p) => p.pnl.pending.is && p.pnl.pending.parts === null)
        .map((p) => p.contractId),
    },
    /** What positions carried at cost are worth above it, for the drawdown: in no equity or P&L figure. */
    uncounted: sum(positions.map((p) => p.pnl.uncounted)),
    /** What the loss limits count of them beyond the P&L, for a period that ends and one that starts at as_of (`position-pnl.ts`). */
    limitAtEnd: sum(positions.map((p) => p.pnl.limitAtEnd)),
    limitAtStart: sum(positions.map((p) => p.pnl.limitAtStart)),
    flows,
    cash,
    equity: cash + sum(positions.map((p) => p.pnl.equityValue)),
    /** Events the P&L could not place: each makes the tie-out fail. */
    suspects: [
      ...unattributed.map((e) => e.id),
      ...positions
        .filter((p) => p.pnl.short)
        .flatMap((p) => mine.filter((e) => e.contractId === p.contractId).map((e) => e.id)),
    ],
    estimatedFees: live.filter((e) => e.estimated).map((e) => e.id),
  };
}
export type AccountPnl = ReturnType<typeof accountPnl>;
