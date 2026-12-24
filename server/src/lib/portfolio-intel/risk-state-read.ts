/**
 * R5 — an account type's risk state at as_of, from stored data
 * (`risk/status-read.ts` `riskStatusAt`): "none active", the active
 * responses, or "unknown" with the reason.
 *
 * `risk/responses-read.ts` answers a database without the portfolio
 * tables, and an account type with no account, with an empty list. Here
 * both are "unknown": nothing was read that says no response is on. So
 * are a read that fails, an account with no dollar rate, and figures
 * that rest on a stale or missing mark or a failed tie-out.
 *
 * A live account must also have been reconciled: `pnl/get-pnl.ts` asks
 * only that its latest run matched, whenever that was. Here the run must
 * be recent, and must have seen every ledger event of the account.
 *
 * OWNER DECISION NEEDED BEFORE ACTIVATION: a stale day anywhere in the
 * equity curve makes the state unknown, because the drawdown is measured
 * from the curve's peak and a peak on a stale mark is not known. One such
 * day keeps the state unknown for good, even when the account later holds
 * nothing. It fails closed on purpose; whether and how such a day can be
 * cleared is for the owner to decide.
 *
 * The reads are not one database snapshot (`request.ts`). Read-only.
 */

import { and, desc, eq, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { reconciliationRuns } from "../../db/schema/portfolio-ledger.ts";
import { getBalances } from "../ledger/read.ts";
import { accountsOf, eventsOf } from "../ledger/store.ts";
import type { AccountType } from "../ledger/types.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { readError, type RiskState } from "./context.ts";

/**
 * How old a matched reconciliation may be. The reconciliation job runs
 * once a day, so this is a day plus two hours for a late run, the
 * allowance `DB_BACKUP_STALE_MS` (`alerts.ts`) gives the other daily job.
 */
export const RECONCILIATION_MAX_AGE_MS = 26 * 3_600_000;

/** Why a live account's figures are not confirmed by its venue at as_of, or null. */
async function unreconciled(db: DB, accountId: string, asOf: number): Promise<string | null> {
  const run = (
    await db
      .select()
      .from(reconciliationRuns)
      .where(
        and(
          eq(reconciliationRuns.accountId, accountId),
          lte(reconciliationRuns.at, new Date(asOf)),
        ),
      )
      .orderBy(desc(reconciliationRuns.at), desc(reconciliationRuns.id))
      .limit(1)
  ).at(0);
  if (run?.status !== "matched")
    return `${accountId}: not matched to the venue (${run?.status ?? "never reconciled"})`;
  const at = run.at.getTime();
  if (asOf - at > RECONCILIATION_MAX_AGE_MS)
    return `${accountId}: last matched to the venue more than 26 hours ago`;
  // an event from after the run, or one entered after it for an earlier time, was not compared
  const unseen = (await eventsOf(db, accountId)).some(
    (e) => e.venueTime <= asOf && (e.venueTime > at || e.recordedAt > run.recordedAt.getTime()),
  );
  return unseen ? `${accountId}: ledger events since it was last matched to the venue` : null;
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function riskStateAt(db: DB, type: AccountType, asOf: number): Promise<RiskState> {
  const unknown = (reason: string): RiskState => ({ state: "unknown", asOf, reason });
  try {
    const s = await riskStatusAt(db, type, asOf, asOf);
    if (s.accounts === 0) return unknown(`no ${type} account exists`);
    const pnl = await getPnl(db, type, "season", null, asOf, "exit", asOf);
    if (!pnl.final) return unknown(pnl.notFinalBecause.join("; "));
    if (type === "live")
      for (const a of await accountsOf(db, type)) {
        const why = await unreconciled(db, a.id, asOf);
        if (why !== null) return unknown(why);
      }
    const noRate = (await getBalances(db, type, asOf)).accounts.filter((b) => b.usdRate === null);
    if (noRate.length > 0)
      return unknown(`no dollar rate for ${noRate.map((b) => b.accountId).join(", ")}`);
    const stale = s.drawdownHistory.days.filter((d) => d.stale).length;
    if (stale > 0)
      return unknown(
        `${String(stale)} day(s) of the equity curve rest on a stale mark or do not tie out`,
      );
    // the history's own figure: the status rounds it for display, and the peak is worked out from it
    const drawdownPct = Math.max(-s.drawdownHistory.current.pct, 0);
    return s.responses.length === 0
      ? { state: "none active", asOf, drawdownPct }
      : { state: "active", asOf, drawdownPct, responses: s.responses };
  } catch (e) {
    return unknown(`the risk status could not be read: ${readError(e)}`);
  }
}
