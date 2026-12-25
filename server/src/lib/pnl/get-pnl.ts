/**
 * Task 023 — `get_pnl(account_type, period, group_by, as_of, mark)` and
 * `get_position_pnl(position_id, as_of)` from stored data.
 *
 * Every result names the account type, the lot method and the mark
 * method. The tie-out is run each time, on exit marks in the account's
 * own currency. A result is final only when every account ties out, no
 * mark is stale, and (for live accounts) the latest reconciliation
 * against the venue matched. Paper and live are never read together.
 */

import { desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { reconciliationRuns } from "../../db/schema/portfolio-ledger.ts";
import { usdRate } from "../ledger/balances.ts";
import { ratesOf } from "../ledger/read.ts";
import { portfolioSettingsAt, readPortfolioSettings } from "../ledger/settings.ts";
import type { AccountType } from "../ledger/types.ts";
import { accountPnl } from "./account-pnl.ts";
import { dollarView } from "./dollars.ts";
import { groupBy, type GroupKey } from "./group.ts";
import { accountInputs, lotMethodAt } from "./inputs-read.ts";
import { labelRows } from "./labels-read.ts";
import { periodAt, type PeriodKind } from "./periods.ts";
import { periodPnl } from "./tie-out.ts";
import { accountView } from "./view.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param period day, NFL week, season or all
 * @param group what to group positions by, or null
 * @param asOf unix ms
 * @param mark which mark the headline unrealized figure uses; the tie-out always uses exit marks
 * @param now when this is produced: the lot method in force now applies to all history
 */
export async function getPnl(
  db: DB,
  type: AccountType,
  period: PeriodKind,
  group: GroupKey | null,
  asOf: number,
  mark: "exit" | "mid" = "exit",
  now: number = Date.now(),
) {
  const method = lotMethodAt(now);
  const p = periodAt(period, asOf);
  const end = await accountInputs(db, type, p.end, method);
  const start = await accountInputs(db, type, p.start, method);
  const o = {
    rates: await ratesOf(db),
    treatAsUsd: portfolioSettingsAt(readPortfolioSettings(), now)?.treatAsUsd ?? [],
  };
  const ends = end.inputs.map(accountPnl);
  const periods = ends.map((e) => {
    const before = start.inputs.find((x) => x.account.id === e.accountId);
    return periodPnl(before ? accountPnl(before) : null, e);
  });
  const reasons: string[] = periods.length === 0 ? [`no ${type} account exists`] : [];
  const accounts = [];
  for (const x of periods) {
    const run =
      type === "live"
        ? (
            await db
              .select()
              .from(reconciliationRuns)
              .where(eq(reconciliationRuns.accountId, x.accountId))
              .orderBy(desc(reconciliationRuns.id))
              .limit(1)
          ).at(0)
        : undefined;
    const reconciled = type === "paper" ? null : (run?.status ?? "never reconciled");
    if (!x.tieOut.ok) reasons.push(`${x.accountId}: the tie-out fails`);
    if (x.stale.length + x.unmarked.length > 0)
      reasons.push(`${x.accountId}: a mark is stale or missing`);
    if (type === "live" && reconciled !== "matched")
      reasons.push(`${x.accountId}: not matched to the venue (${String(reconciled)})`);
    const dollars = dollarView(x, usdRate(x.currency, p.start, o), usdRate(x.currency, p.end, o));
    accounts.push(
      accountView(
        x,
        mark,
        dollars,
        { start: start.archived.has(x.accountId), end: end.archived.has(x.accountId) },
        reconciled,
      ),
    );
  }
  return {
    accountType: type,
    period: p,
    lotMethod: method,
    markMethod: mark,
    asOf,
    accounts,
    groups: group ? { by: group, rows: groupBy(await labelRows(db, ends, end), group) } : null,
    /** Final only when nothing below is listed. */
    final: reasons.length === 0,
    notFinalBecause: reasons,
    /** `archivedAtStart`: the accounts a reset had already replaced when the period began. */
    states: { ends, periods, archivedAtStart: start.archived },
  };
}

/**
 * @param db the Drizzle client
 * @param positionId `<account id>:<contract id>`
 * @param asOf unix ms
 * @returns the position's lots, realized events, unrealized and pending P&L and its ledger events; null when unknown
 */
export async function getPositionPnl(
  db: DB,
  positionId: string,
  asOf: number,
  now: number = Date.now(),
) {
  const cut = positionId.indexOf(":");
  const [accountId, contractId] = [positionId.slice(0, cut), positionId.slice(cut + 1)];
  const method = lotMethodAt(now);
  for (const type of ["paper", "live"] as const) {
    const i = (await accountInputs(db, type, asOf, method)).inputs.find(
      (x) => x.account.id === accountId,
    );
    const pnl = i
      ? accountPnl(i).positions.find((p) => p.contractId === contractId)?.pnl
      : undefined;
    if (i && pnl)
      return {
        positionId,
        accountType: type,
        lotMethod: method,
        markMethod: "exit" as const,
        asOf,
        pnl,
        events: i.events.filter((e) => e.contractId === contractId && e.venueTime <= asOf),
      };
  }
  return null;
}
