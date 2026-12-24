/**
 * Task 026 — the equity curve of one account type by day, from Task
 * 023's period series (each day's P&L and ending equity, tied out), and
 * its drawdowns. The accounts of the type are added day by day; a day
 * that does not tie out or rests on a stale mark is flagged. The equity of
 * an account replaced by a reset leaves the curve as money taken out; its
 * P&L stays in, so a reset neither ends nor shrinks a drawdown. Read-only.
 */

import type { DB } from "../../db/client.ts";
import type { AccountType } from "../ledger/types.ts";
import { pnlSeries } from "../pnl/series-read.ts";
import { drawdowns, type Day } from "./drawdown.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function equityDays(
  db: DB,
  type: AccountType,
  asOf: number,
  now: number = Date.now(),
): Promise<Day[]> {
  const s = await pnlSeries(db, type, "day", asOf, now);
  const by = new Map<number, { pnl: bigint; archivedPnl: bigint; end: bigint; stale: boolean }>();
  for (const r of s.rows) {
    const d = by.get(r.to) ?? { pnl: 0n, archivedPnl: 0n, end: 0n, stale: false };
    by.set(r.to, {
      pnl: d.pnl + r.total,
      archivedPnl: d.archivedPnl + (r.archived ? r.total : 0n),
      end: d.end + (r.archived ? 0n : r.endEquity),
      stale: d.stale || !r.final,
    });
  }
  let prev = 0n;
  return [...by]
    .sort((a, b) => a[0] - b[0])
    .map(([t, d]) => {
      const day = {
        t,
        startEquity: prev,
        endEquity: d.end,
        pnl: d.pnl,
        archivedPnl: d.archivedPnl,
        stale: d.stale,
      };
      prev = d.end;
      return day;
    });
}

/** The drawdowns of one account type at as_of, with the days they come from. */
export async function drawdownsAt(
  db: DB,
  type: AccountType,
  asOf: number,
  now: number = Date.now(),
) {
  const days = await equityDays(db, type, asOf, now);
  return { days, ...drawdowns(days) };
}
