/**
 * Task 023 — one account's period P&L as plain numbers for output: the
 * realized figures by kind, the change in unrealized on the chosen mark
 * (and on the other beside it), pending, flows, equity, the tie-out and
 * the dollar view. Every figure keeps its breakdown. Pure.
 */

import { num } from "./dec.ts";
import type { dollarView } from "./dollars.ts";
import { shown } from "./parts.ts";
import type { PeriodPnl } from "./tie-out.ts";

type Dollars = ReturnType<typeof dollarView>;

/**
 * @param p the account's period P&L
 * @param mark which mark the headline unrealized figure uses
 * @param dollars the dollar view, when a rate exists at both ends
 * @param archived whether a reset had replaced the account by the period's start, and by its end
 * @param reconciled for a live account, the status of its latest reconciliation; null for paper
 */
export function accountView(
  p: PeriodPnl,
  mark: "exit" | "mid",
  dollars: Dollars,
  archived: { start: boolean; end: boolean },
  reconciled: string | null,
) {
  const headline = mark === "exit" ? p.unrealizedChange : p.unrealizedChangeMid;
  return {
    accountId: p.accountId,
    accountType: p.accountType,
    currency: p.currency,
    lotMethod: p.method,
    markMethod: mark,
    realized: {
      sales: shown(p.realized.closes),
      settlements: shown(p.realized.settlements),
      /** Voids are reported apart. */
      voids: shown(p.realized.voids),
      accountFees: shown(p.realized.account),
      all: shown(p.realized.all),
    },
    unrealizedChange: shown(headline),
    unrealizedChangeOnExitMarks: shown(p.unrealizedChange),
    unrealizedChangeOnMidMarks: shown(p.unrealizedChangeMid),
    /** Expected, awaiting settlement: in neither realized nor unrealized. */
    pending: {
      ...shown(p.pending.parts),
      contracts: p.pending.contracts,
      unknown: p.pending.unknown,
    },
    total: num(p.realized.all.total + headline.total),
    flows: {
      deposits: num(p.flows.deposits),
      withdrawals: num(p.flows.withdrawals),
      transfers: num(p.flows.transfers),
      adjustments: num(p.flows.adjustments),
      net: num(p.flows.net),
    },
    startEquity: num(p.startEquity),
    endEquity: num(p.endEquity),
    /** Replaced by a reset by the period's end. */
    archived: archived.end,
    /** The equity limits and returns are measured on: none once archived (`ledger/archived.ts`). Add these across accounts, not the equity. */
    startCapital: archived.start ? 0 : num(p.startEquity),
    endCapital: archived.end ? 0 : num(p.endEquity),
    tieOut: { ok: p.tieOut.ok, difference: num(p.tieOut.difference), events: p.tieOut.events },
    final: p.final,
    stale: p.stale,
    unmarked: p.unmarked,
    estimatedFeeEvents: p.estimatedFees,
    reconciled,
    dollars: dollars.available
      ? {
          available: true as const,
          startRate: dollars.startRate,
          endRate: dollars.endRate,
          realized: num(dollars.realized),
          unrealizedChange: num(dollars.unrealizedChange),
          total: num(dollars.total),
          /** Apart from trading P&L. */
          currencyEffect: num(dollars.currencyEffect),
          flows: num(dollars.flows),
          startEquity: num(dollars.startEquity),
          endEquity: num(dollars.endEquity),
        }
      : { available: false as const, unavailable: dollars.reason },
  };
}
