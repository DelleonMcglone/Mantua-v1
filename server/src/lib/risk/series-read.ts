/**
 * Task 026 — the equity curve of one account type by day, from Task
 * 023's period series (each day's P&L and ending equity, tied out), and
 * its drawdowns. The accounts of the type are added day by day; a day
 * that does not tie out or rests on a stale mark is flagged.
 *
 * The equity curve holds the capital (`ledger/archived.ts`), so the money of
 * an account a reset archived leaves it. Each day is cut just before every
 * deposit, withdrawal and reset, so money that comes or goes changes no
 * result made before it. In each piece, what an account earns or loses is
 * measured on the money it was made on:
 *
 *   accounts in use       together, on their money
 *   an archived account   on its own money and that of the other
 *                         strategies, as if it had never been replaced
 *
 * A position whose market has closed, or that nobody buys any more, keeps its
 * last value (`uncounted`, Task 023), so that is neither a gain nor a loss.
 * How fast a gain wins back a drawdown is `drawdown.ts`'s rule. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { replacementsOf } from "../ledger/archived.ts";
import type { AccountType } from "../ledger/types.ts";
import type { PeriodRow } from "../pnl/csv.ts";
import type { PnlReads } from "../pnl/inputs-read.ts";
import { pnlSeries, type Piece } from "../pnl/series-read.ts";
import { drawdowns, type Day } from "./drawdown.ts";

/** A piece's P&L in parts, each with the money it was made on: losses first, so a gain beside a loss does not hide it. */
export function partsOf(piece: readonly Piece[], replaced: ReadonlyMap<string, string>) {
  /** The first account of a line of resets. */
  const first = (id: string): string => {
    const before = replaced.get(id);
    return before === undefined ? id : first(before);
  };
  const inUse = piece.filter((x) => !x.archived);
  const money = (xs: readonly Piece[]) => xs.reduce((a, x) => a + x.money, 0n);
  const parts = [
    {
      pnl: inUse.reduce((a, x) => a + x.pnl, 0n),
      base: money(inUse),
      by: { accounts: inUse.map((x) => x.account), archived: false },
    },
    ...piece
      .filter((x) => x.archived)
      .map((x) => ({
        pnl: x.pnl,
        base: x.money + money(inUse.filter((o) => first(o.account) !== first(x.account))),
        by: { accounts: [x.account], archived: true },
      })),
  ].filter((p) => p.pnl !== 0n);
  return [...parts.filter((p) => p.pnl < 0n), ...parts.filter((p) => p.pnl > 0n)];
}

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
  reads?: PnlReads,
): Promise<Day[]> {
  const s = await pnlSeries(db, type, "day", asOf, now, reads);
  const replaced = await replacementsOf(db, type);
  const by = new Map<number, PeriodRow[]>();
  for (const r of s.rows) by.set(r.to, [...(by.get(r.to) ?? []), r]);
  let prev = 0n;
  return [...by]
    .sort((a, b) => a[0] - b[0])
    .map(([t, rows]) => {
      const end = rows.reduce((a, r) => a + (r.archived ? 0n : r.endEquity), 0n);
      const day = {
        t,
        startEquity: prev,
        endEquity: end,
        pnl: rows.reduce((a, r) => a + r.total, 0n),
        parts: (s.pieces.get(t) ?? []).flatMap((x) =>
          partsOf(x.accounts, replaced).map((p) => ({ ...p, t: x.to })),
        ),
        stale: rows.some((r) => !r.final),
      };
      prev = end;
      return day;
    });
}

/** The drawdowns of one account type at as_of, with the days they come from. */
export async function drawdownsAt(
  db: DB,
  type: AccountType,
  asOf: number,
  now: number = Date.now(),
  reads?: PnlReads,
) {
  const days = await equityDays(db, type, asOf, now, reads);
  return { days, ...drawdowns(days) };
}
