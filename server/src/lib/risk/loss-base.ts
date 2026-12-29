/**
 * Task 026 — the money a period's loss limits are a share of: the equity
 * at the period's start. When there was none (every account was opened
 * during the period), it is the money put in before the first trade or
 * other P&L made on it, an account reset by then counted once, at its new
 * size. Money added later does not count: a new account, a deposit or a
 * reset after a loss never makes that loss a smaller share. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { replacementsOf } from "../ledger/archived.ts";
import type { AccountType, LedgerEvent } from "../ledger/types.ts";
import { FLOWS } from "../pnl/account-pnl.ts";
import { micro, num, type Micro } from "../pnl/dec.ts";
import { pnlReads, type PnlReads } from "../pnl/inputs-read.ts";
import { effective } from "../pnl/lots.ts";

/**
 * @param events the events of every account of the type
 * @param start the period's start (exclusive)
 * @param end the period's end or as_of (inclusive)
 * @param replaced the account each replacement took over from, by the replacement's id
 * @returns the money the period opened with: 0 when none was put in
 */
export function openingMoney(
  events: readonly LedgerEvent[],
  start: number,
  end: number,
  replaced: ReadonlyMap<string, string>,
): number {
  const by = new Map<string, Micro>();
  const total = () => [...by.values()].reduce((a, x) => a + x, 0n);
  // in time order; within one moment, in the order they were recorded
  for (const e of effective(events, end)) {
    if (e.venueTime <= start) continue;
    if (FLOWS.some((f) => f === e.type)) {
      by.set(e.accountId, (by.get(e.accountId) ?? 0n) + micro(e.amount));
      const old = replaced.get(e.accountId);
      if (old !== undefined) by.set(old, 0n);
    } else if (total() > 0n) break;
  }
  return Math.max(num(total()), 0);
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param period the period's start and end
 * @param startCapital the capital at the period's start (Task 023)
 * @param reads the run's reads, when it asks for more than this
 */
export async function lossBase(
  db: DB,
  type: AccountType,
  period: { start: number; end: number },
  startCapital: number,
  reads: PnlReads = pnlReads(db, type),
): Promise<number> {
  if (startCapital > 0) return startCapital;
  const { events } = await reads.ledger(period.end);
  const replaced = await replacementsOf(db, type);
  return openingMoney([...events.values()].flat(), period.start, period.end, replaced);
}
