/**
 * Task 023 — P&L over time from stored data: one row per account and
 * period (day, NFL week or season) with realized, the change in
 * unrealized, the total and the running total; the equity curve; and the
 * two return measures over the whole span; and each period in pieces, cut
 * just before every flow, for the drawdown (Task 026). Each period is the difference
 * between the account's state at its two ends, and each is tied out.
 * Read-only.
 */

import type { DB } from "../../db/client.ts";
import type { AccountType } from "../ledger/types.ts";
import { accountPnl, type AccountPnl } from "./account-pnl.ts";
import type { PeriodRow } from "./csv.ts";
import { micro, num, ZERO, type Micro } from "./dec.ts";
import { lotMethodAt, pnlReads, type PnlReads } from "./inputs-read.ts";
import { effective } from "./lots.ts";
import { periodsBetween, type PeriodKind } from "./periods.ts";
import { simpleReturn, timeWeightedReturn } from "./returns.ts";
import { periodPnl } from "./tie-out.ts";

/** A piece of a period, and each account over it. */
export interface PeriodPiece {
  to: number;
  accounts: Piece[];
}
/** One account over a piece of a period: any money moved in or out moved at its start. */
export interface Piece {
  account: string;
  /** The equity it started with, after that money. */
  money: Micro;
  /** With what positions carried at cost are worth, which equity and P&L leave out (`uncounted`). */
  pnl: Micro;
  /** Replaced by a reset at or before the piece's start. */
  archived: boolean;
}

const FLOW = ["deposit", "withdrawal", "transfer", "adjustment"];

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param kind day, NFL week or season
 * @param asOf unix ms
 * @param now when this is produced (the lot method in force now applies to all history)
 * @param reads the run's reads, when it asks for more than this
 */
export async function pnlSeries(
  db: DB,
  type: AccountType,
  kind: PeriodKind,
  asOf: number,
  now: number = Date.now(),
  reads: PnlReads = pnlReads(db, type),
) {
  const method = lotMethodAt(now);
  const l = await reads.ledger(asOf);
  const all = [...l.events.values()].flat().filter((e) => e.venueTime <= asOf);
  const first = Math.min(...all.map((e) => e.venueTime));
  if (all.length === 0)
    return {
      accountType: type,
      lotMethod: method,
      markMethod: "exit" as const,
      rows: [],
      curve: [],
      returns: [],
      pieces: new Map<number, PeriodPiece[]>(),
    };
  const periods = periodsBetween(kind, first, asOf);
  const states = new Map<number, AccountPnl[]>();
  const archived = new Map<number, ReadonlySet<string>>();
  const at = async (t: number): Promise<AccountPnl[]> => {
    const known = states.get(t);
    if (known) return known;
    const i = await reads.inputs(t, method);
    const s = i.inputs.map(accountPnl);
    archived.set(t, i.archived);
    states.set(t, s);
    return s;
  };
  const rows: PeriodRow[] = [];
  const curve: { t: number; accountId: string; equity: number }[] = [];
  const returns = [];
  for (const a of l.accounts) {
    let cumulative = ZERO;
    for (const p of periods) {
      const before = (await at(p.start)).find((x) => x.accountId === a.id) ?? null;
      const after = (await at(p.end)).find((x) => x.accountId === a.id);
      if (!after) continue;
      const x = periodPnl(before, after);
      cumulative += x.total;
      rows.push({
        accountType: type,
        account: a.id,
        currency: a.currency,
        period: p.label,
        from: p.start,
        to: p.end,
        lotMethod: method,
        markMethod: "exit",
        realized: x.realized.all.total,
        unrealizedChange: x.unrealizedChange.total,
        total: x.total,
        cumulative,
        endEquity: x.endEquity,
        startEquity: x.startEquity,
        archived: archived.get(p.end)?.has(a.id) ?? false,
        tiesOut: x.tieOut.ok,
        final: x.final,
      });
      curve.push({ t: p.end, accountId: a.id, equity: num(x.endEquity) });
    }
    // the whole span: equity just before each flow, for the time-weighted return
    const flows = [];
    for (const e of effective(l.events.get(a.id) ?? [], asOf).filter((e) =>
      FLOW.includes(e.type),
    )) {
      const before = (await at(e.venueTime - 1)).find((x) => x.accountId === a.id);
      flows.push({ equityBefore: before?.equity ?? ZERO, amount: micro(e.amount) });
    }
    const end = (await at(asOf)).find((x) => x.accountId === a.id);
    if (!end) continue;
    const whole = periodPnl(null, end);
    returns.push({
      accountId: a.id,
      totalPnl: num(whole.total),
      /** Total P&L ÷ the money put in. */
      simple: simpleReturn(whole.total, ZERO, whole.flows.net),
      /** Not distorted by deposits and withdrawals. */
      timeWeighted: timeWeightedReturn(ZERO, flows, end.equity),
    });
  }
  // a reset opens its new account with a deposit, so every change of size is a flow
  const cuts = [
    ...new Set(all.filter((e) => FLOW.includes(e.type)).map((e) => e.venueTime - 1)),
  ].sort((x, y) => x - y);
  const pieces = new Map<number, PeriodPiece[]>();
  for (const p of periods) {
    const times = [p.start, ...cuts.filter((t) => t > p.start && t < p.end), p.end];
    const out: PeriodPiece[] = [];
    for (let k = 1; k < times.length; k++) {
      const before = new Map((await at(times[k - 1])).map((x) => [x.accountId, x]));
      const after = await at(times[k]);
      out.push({
        to: times[k],
        accounts: after.map((end) => {
          const start = before.get(end.accountId) ?? null;
          const x = periodPnl(start, end);
          const waiting = start?.uncounted ?? ZERO;
          return {
            account: end.accountId,
            money: x.endEquity - x.total + waiting,
            pnl: x.total + end.uncounted - waiting,
            archived: archived.get(times[k])?.has(end.accountId) ?? false,
          };
        }),
      });
    }
    pieces.set(p.end, out);
  }
  return {
    accountType: type,
    lotMethod: method,
    markMethod: "exit" as const,
    rows,
    curve,
    returns,
    /** By the period's end. */
    pieces,
  };
}
