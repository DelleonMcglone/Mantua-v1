/**
 * Task 023 — the tie-out: P&L must explain the change in equity.
 *
 *   starting equity + deposits − withdrawals + transfers + adjustments
 *     + realized P&L + change in unrealized P&L (exit marks)
 *     = ending equity
 *
 * in the account's own currency, where it is exact. The two sides are
 * computed apart: equity from the sum of ledger amounts and the marks,
 * P&L from the lots. Any difference beyond one millionth is an error: it
 * is shown with the events the P&L could not place, it alerts, and the
 * P&L of that period is not final. The dollar view adds the currency
 * effect (`dollars.ts`).
 */

import type { AccountPnl } from "./account-pnl.ts";
import { ZERO, type Micro } from "./dec.ts";
import { less, NONE, type Parts } from "./parts.ts";

/** The largest difference that is rounding, in millionths. */
export const TOLERANCE: Micro = 1n;

/**
 * The P&L of a period for one account, with its tie-out.
 * @param start the account at the period's start, or null for an account with no history then
 * @param end the account at the period's end
 */
export function periodPnl(start: AccountPnl | null, end: AccountPnl) {
  const r0 = start?.realized;
  const realized = {
    closes: less(end.realized.closes, r0?.closes ?? NONE),
    settlements: less(end.realized.settlements, r0?.settlements ?? NONE),
    voids: less(end.realized.voids, r0?.voids ?? NONE),
    account: less(end.realized.account, r0?.account ?? NONE),
    all: less(end.realized.all, r0?.all ?? NONE),
  };
  const unrealizedChange: Parts = less(end.unrealized.exit, start?.unrealized.exit ?? NONE);
  const midChange: Parts = less(end.unrealized.mid, start?.unrealized.mid ?? NONE);
  const f0 = start?.flows;
  const flows = {
    deposits: end.flows.deposits - (f0?.deposits ?? ZERO),
    withdrawals: end.flows.withdrawals - (f0?.withdrawals ?? ZERO),
    transfers: end.flows.transfers - (f0?.transfers ?? ZERO),
    adjustments: end.flows.adjustments - (f0?.adjustments ?? ZERO),
    net: end.flows.net - (f0?.net ?? ZERO),
  };
  const startEquity = start?.equity ?? ZERO;
  const total = realized.all.total + unrealizedChange.total;
  const explained = startEquity + flows.net + total;
  const difference = end.equity - explained;
  const ok = (difference < 0n ? -difference : difference) <= TOLERANCE;
  return {
    accountId: end.accountId,
    accountType: end.accountType,
    currency: end.currency,
    method: end.method,
    from: start?.asOf ?? null,
    to: end.asOf,
    realized,
    unrealizedChange,
    /** The same change on mid marks, shown beside the exit figure. */
    unrealizedChangeMid: midChange,
    /** Positions awaiting settlement at the period's end: expected, and in neither figure above. */
    pending: end.pending,
    total,
    /** What positions carried at cost were worth above it at each end: in no figure here, but in the loss limits and the drawdown (Task 026). */
    uncounted: { start: start?.uncounted ?? ZERO, end: end.uncounted },
    flows,
    startEquity,
    endEquity: end.equity,
    tieOut: {
      ok,
      difference,
      explained,
      /** Events the P&L could not place, when the tie-out fails. */
      events: ok ? [] : end.suspects,
    },
    /** P&L is final only when it ties out. Stale marks are flagged, not final either. */
    final: ok && end.unrealized.stale.length === 0 && end.unrealized.unmarked.length === 0,
    stale: end.unrealized.stale,
    unmarked: end.unrealized.unmarked,
    estimatedFees: end.estimatedFees,
  };
}
export type PeriodPnl = ReturnType<typeof periodPnl>;
