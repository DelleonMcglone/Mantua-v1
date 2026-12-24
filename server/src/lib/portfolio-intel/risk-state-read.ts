/**
 * R5 — an account type's risk state at as_of, from stored data
 * (`risk/status-read.ts` `riskStatusAt`): "none active", the active
 * responses, or "unknown" with the reason.
 *
 * `risk/responses-read.ts` answers a database without the portfolio
 * tables, and an account type with no account, with an empty list. Here
 * both are "unknown": nothing was read that says no response is on. So
 * are a read that fails, an account with no dollar rate, and figures that rest on a stale or missing
 * mark, a failed tie-out or an unmatched reconciliation. A stale day
 * anywhere in the equity curve counts, because the drawdown is measured
 * from the curve's peak. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { getBalances } from "../ledger/read.ts";
import type { AccountType } from "../ledger/types.ts";
import { getPnl } from "../pnl/get-pnl.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { readError, type RiskState } from "./context.ts";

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
    const noRate = (await getBalances(db, type, asOf)).accounts.filter((b) => b.usdRate === null);
    if (noRate.length > 0)
      return unknown(`no dollar rate for ${noRate.map((b) => b.accountId).join(", ")}`);
    const stale = s.drawdownHistory.days.filter((d) => d.stale).length;
    if (stale > 0)
      return unknown(
        `${String(stale)} day(s) of the equity curve rest on a stale mark or do not tie out`,
      );
    const drawdownPct = s.drawdown.currentPct;
    return s.responses.length === 0
      ? { state: "none active", asOf, drawdownPct }
      : { state: "active", asOf, drawdownPct, responses: s.responses };
  } catch (e) {
    return unknown(`the risk status could not be read: ${readError(e)}`);
  }
}
