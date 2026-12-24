/**
 * Task 026 — what a portfolio report holds, for one account type, from
 * stored data. Daily: equity, cash, the day's P&L, open positions with
 * marks, exposure, risk status, drawdown, reconciliation and tie-out.
 * Weekly adds the pre-kickoff exposure snapshot, the week's calls,
 * attribution and skill against luck, notable trades, limit events and
 * forward drawdown risk. Season adds benchmarks, the drawdown history
 * with what drove each drawdown, and the policy's changes. A report whose
 * Task 023 tie-out or Task 022 reconciliation fails is incomplete, with
 * the reason. Read-only.
 */

import { desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { reconciliationRuns } from "../../db/schema/portfolio-ledger.ts";
import { getExposure } from "../exposure/get-exposure.ts";
import { marksAt } from "../ledger/mark-read.ts";
import { markKey } from "../ledger/mark.ts";
import { held } from "../ledger/positions.ts";
import { accountsOf } from "../ledger/store.ts";
import { getBalances, getPositions } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { extrasFor, PERIOD, type ReportKind } from "./report-extra-read.ts";
import { riskStatusAt } from "./status-read.ts";

export type { ReportKind };

async function reconciled(db: DB, type: AccountType) {
  if (type === "paper") return [];
  const out = [];
  for (const a of await accountsOf(db, type)) {
    const r = (
      await db
        .select()
        .from(reconciliationRuns)
        .where(eq(reconciliationRuns.accountId, a.id))
        .orderBy(desc(reconciliationRuns.id))
        .limit(1)
    ).at(0);
    out.push({ accountId: a.id, status: r?.status ?? "never reconciled", runId: r?.id ?? null });
  }
  return out;
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param kind daily, weekly or season
 * @param asOf unix ms
 */
export async function portfolioReport(
  db: DB,
  type: AccountType,
  kind: ReportKind,
  asOf: number,
  now: number = Date.now(),
) {
  const pnl = await getPnl(db, type, PERIOD[kind], "game", asOf, "exit", now);
  const positions = await getPositions(db, type, asOf);
  const open = held(positions.positions);
  const marks = await marksAt(db, open, asOf);
  const risk = await riskStatusAt(db, type, asOf, now);
  const recon = await reconciled(db, type);
  const incomplete = [
    ...pnl.accounts
      .filter((a) => !a.tieOut.ok)
      .map((a) => `${a.accountId}: Task 023's tie-out fails by ${String(a.tieOut.difference)}`),
    ...recon
      .filter((r) => r.status !== "matched")
      .map((r) => `${r.accountId}: Task 022 reconciliation is "${r.status}"`),
  ];
  const p = pnl.period;
  const { weekly, season } = await extrasFor(db, type, kind, asOf, now, p, risk.drawdownHistory);
  return {
    accountType: type,
    kind,
    asOf,
    period: p,
    final: incomplete.length === 0 && pnl.accounts.length > 0,
    incomplete,
    pnl,
    balances: await getBalances(db, type, asOf),
    open: open.map((x) => ({
      position: x,
      mark: marks.get(markKey(x.accountId, x.contractId)) ?? null,
    })),
    exposure: await getExposure(db, type, asOf),
    risk,
    reconciliation: recon,
    weekly,
    season,
  };
}
export type PortfolioReport = Awaited<ReturnType<typeof portfolioReport>>;
