/**
 * Task 023 — CSV exports: the realized lots, and P&L by period. Amounts
 * are exact decimals with six places. Each file begins with a line saying
 * what it is: a record of the ledger's arithmetic, not tax advice. Pure.
 */

import type { AccountPnl } from "./account-pnl.ts";
import { allocate, text, type Micro } from "./dec.ts";

export const NOT_TAX_ADVICE =
  "# Records from the Mantua portfolio ledger. These are records, not tax advice.";
const cell = (v: string | number | null): string => {
  const s = v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (cells: (string | number | null)[]): string => cells.map(cell).join(",");
const iso = (t: number): string => new Date(t).toISOString();

/**
 * One row per lot closed: what it cost, what it was sold, settled or refunded for, and the fees.
 * @param accounts accounts of one type (paper and live are exported apart)
 */
export function realizedLotsCsv(accounts: readonly AccountPnl[]): string {
  const rows = accounts.flatMap((a) =>
    a.positions.flatMap((p) =>
      p.pnl.realizedEvents.flatMap((c) => {
        const weights = c.lots.map((l) => l.quantity);
        const proceeds = allocate(c.proceeds, weights);
        const closing = allocate(c.feesClose, weights);
        return c.lots.map((l, k) => {
          const [got, fee]: [Micro, Micro] = [proceeds[k] ?? 0n, closing[k] ?? 0n];
          return line([
            a.accountType,
            a.accountId,
            a.venue,
            a.currency,
            p.contractId,
            c.kind,
            c.method,
            l.openedBy,
            c.eventId,
            iso(c.at),
            text(l.quantity),
            text(l.cost),
            text(got),
            text(l.fees),
            text(fee),
            text(got - l.cost - l.fees - fee),
          ]);
        });
      }),
    ),
  );
  return [
    NOT_TAX_ADVICE,
    "account_type,account,venue,currency,contract,kind,lot_method,opening_event,closing_event,closed_at,quantity,cost,proceeds,opening_fees,closing_fees,realized",
    ...rows,
  ].join("\n");
}

export interface PeriodRow {
  accountType: string;
  account: string;
  currency: string;
  period: string;
  from: number;
  to: number;
  lotMethod: string;
  markMethod: string;
  realized: Micro;
  unrealizedChange: Micro;
  total: Micro;
  cumulative: Micro;
  endEquity: Micro;
  /** Not exported: the equity at the period's start, and whether a reset had replaced the account by each end (its equity is then not capital). */
  startEquity: Micro;
  archivedAtStart: boolean;
  archived: boolean;
  tiesOut: boolean;
  final: boolean;
}

/** One row per account and period. A period that does not tie out is marked, and is not final. */
export function periodsCsv(rows: readonly PeriodRow[]): string {
  return [
    NOT_TAX_ADVICE,
    "account_type,account,currency,period,from,to,lot_method,mark_method,realized,change_in_unrealized,total,cumulative,ending_equity,ties_out,final",
    ...rows.map((r) =>
      line([
        r.accountType,
        r.account,
        r.currency,
        r.period,
        iso(r.from),
        iso(r.to),
        r.lotMethod,
        r.markMethod,
        text(r.realized),
        text(r.unrealizedChange),
        text(r.total),
        text(r.cumulative),
        text(r.endEquity),
        r.tiesOut ? "yes" : "NO",
        r.final ? "yes" : "NO",
      ]),
    ),
  ].join("\n");
}
