/**
 * Task 025 — `attribute(period, account_type, group_by)` and
 * `trade_report_card(trade_id)` from stored data. The period's P&L and
 * its tie-out are Task 023's (`get_pnl`); the trades are Task 023's lots
 * with their Task 020 and 021 links; the universe of calls is Task 020's
 * own scored calls. Paper and live are never read together, and every
 * result says which it is. Read-only; nothing is changed by a finding.
 */

import type { DB } from "../../db/client.ts";
import type { AccountType } from "../ledger/types.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import type { PeriodKind } from "../pnl/periods.ts";
import { payouts, recordedRows, scoreRecorded } from "../trade-quality/track-read.ts";
import type { Grouping } from "./aggregate.ts";
import { analyze } from "./analyze.ts";
import { reportCard } from "./card.ts";
import { attributionSettingsAt } from "./settings.ts";
import { tradesIn } from "./trades-read.ts";

/**
 * @param db the Drizzle client
 * @param period day, NFL week, season or all
 * @param type paper or live
 * @param groupBy one grouping, or null for every one
 * @param asOf unix ms
 */
export async function attributeAt(
  db: DB,
  period: PeriodKind,
  type: AccountType,
  groupBy: Grouping | null,
  asOf: number,
  now: number = Date.now(),
) {
  const pnl = await getPnl(db, type, period, null, asOf, "exit", now);
  const { trades } = await tradesIn(db, type, pnl.period.start, pnl.period.end, now);
  const scored = scoreRecorded(await recordedRows(db), await payouts(db)).filter(
    (c) => c.at === undefined || (c.at > pnl.period.start && c.at <= pnl.period.end),
  );
  const open = pnl.states.ends.flatMap((a) =>
    a.positions
      .filter((p) => p.pnl.open.quantity > 0n)
      .map((p) => ({
        contractId: p.contractId,
        unrealized:
          p.pnl.unrealized.exit === null ? null : Number(p.pnl.unrealized.exit.total) / 1e6,
        stale: p.pnl.unrealized.stale,
      })),
  );
  const result = analyze({
    accountType: type,
    trades,
    calls: scored,
    capitalUsd: pnl.accounts.reduce((s, a) => s + a.endCapital, 0),
    tieOut: pnl.accounts.map((a) => ({
      accountId: a.accountId,
      ok: a.tieOut.ok,
      difference: a.tieOut.difference,
    })),
    settings: attributionSettingsAt(asOf),
    open,
    groupBy,
  });
  return {
    ...result,
    period: pnl.period,
    lotMethod: pnl.lotMethod,
    asOf,
    accounts: pnl.accounts.length,
  };
}

/**
 * @param db the Drizzle client
 * @param tradeId `<account id>:<contract id>:<opening event id>:<closing event id>`
 * @param asOf unix ms
 * @returns the trade's report card, or null when no such trade is realized by as_of
 */
export async function tradeReportCard(
  db: DB,
  tradeId: string,
  asOf: number,
  now: number = Date.now(),
) {
  for (const type of ["paper", "live"] as const) {
    const { trades } = await tradesIn(db, type, 0, asOf, now);
    const t = trades.find((x) => x.id === tradeId);
    if (t)
      return {
        accountType: type,
        card: reportCard(t, attributionSettingsAt(asOf).executionTolerance),
      };
  }
  return null;
}
