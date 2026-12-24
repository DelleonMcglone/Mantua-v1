/**
 * Task 026 — the equity curve of one account type by day, from Task
 * 023's period series (each day's P&L and ending equity, tied out), and
 * its drawdowns. The accounts of the type are added day by day; a day
 * that does not tie out or rests on a stale mark is flagged.
 *
 * The reset itself neither ends, shrinks nor deepens a drawdown, whatever the new
 * account's size. The equity curve holds the capital (`ledger/archived.ts`),
 * so the archived account's money leaves it. What each account earns or
 * loses is measured on the money it was made on:
 *
 *   accounts in use at the day's start   together, on their equity
 *   one a reset opened that day          on its own deposit
 *   one archived before that day         on its own equity
 *
 * the last two with the accounts of the other strategies beside them, as if
 * the account had never been replaced. An archived account's gain is
 * measured on the money of its replacement too: a small account's win must
 * not wipe out a large one's drawdown. Percentages stay time-weighted: what
 * an account in use wins is measured on its own size, however small a reset
 * made it. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { replacementsOf } from "../ledger/archived.ts";
import type { AccountType } from "../ledger/types.ts";
import type { PeriodRow } from "../pnl/csv.ts";
import { pnlSeries } from "../pnl/series-read.ts";
import { drawdowns, type Day } from "./drawdown.ts";

/** One day's P&L in parts, each with the money it was made on. */
export function partsOf(rows: readonly PeriodRow[], replaced: ReadonlyMap<string, string>) {
  const archivedAtStart = new Set(rows.filter((r) => r.archivedAtStart).map((r) => r.account));
  /** The first account of a line of resets. */
  const first = (id: string): string => {
    const before = replaced.get(id);
    return before === undefined ? id : first(before);
  };
  /** The money an account started the day with, and what was added or taken out. */
  const own = (r: PeriodRow) => {
    const flow = r.endEquity - r.startEquity - r.total;
    return { start: r.startEquity, flow };
  };
  const openedByReset = (r: PeriodRow) => {
    const before = replaced.get(r.account);
    return before !== undefined && !archivedAtStart.has(before);
  };
  const base = (rs: readonly PeriodRow[]) => {
    const [start, flow] = rs.map(own).reduce(([a, f], x) => [a + x.start, f + x.flow], [0n, 0n]);
    return start + (flow > 0n ? flow : 0n);
  };
  const inUse = rows.filter((r) => !r.archivedAtStart && !openedByReset(r));
  // a gain in an account archived by the day's end is shared by all the money in use that day, the
  // replacement's too, so it cannot win back more of a drawdown than it is worth
  const lateGain = (r: PeriodRow) => r.archived && r.total > 0n;
  const together = inUse.filter((r) => !lateGain(r));
  return [
    { pnl: together.reduce((a, r) => a + r.total, 0n), base: base(inUse) },
    ...rows
      .filter((r) => !together.includes(r) && r.total !== 0n)
      .map((r) => {
        const others = rows.filter((o) => o !== r && !o.archivedAtStart);
        const beside = lateGain(r)
          ? others.reduce((a, o) => a + base([o]), 0n)
          : others
              .filter((o) => inUse.includes(o) && first(o.account) !== first(r.account))
              .reduce((a, o) => a + o.startEquity, 0n);
        return { pnl: r.total, base: base([r]) + beside };
      }),
  ];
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
): Promise<Day[]> {
  const s = await pnlSeries(db, type, "day", asOf, now);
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
        parts: partsOf(rows, replaced),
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
) {
  const days = await equityDays(db, type, asOf, now);
  return { days, ...drawdowns(days) };
}
