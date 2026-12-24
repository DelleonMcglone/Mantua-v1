/**
 * Task 026 — the money a period's loss limits are a share of: the equity
 * at the period's start. When there was none (every account was opened
 * during the period), it is the money put in before the first trade or
 * other P&L of the period, in accounts not archived by then. Money added
 * later does not count: a new account, a deposit or a reset after a loss
 * never makes that loss a smaller share. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { archivedAt } from "../ledger/archived.ts";
import { ledgerAt } from "../ledger/read.ts";
import type { AccountType, LedgerEvent } from "../ledger/types.ts";
import { micro, num, sum } from "../pnl/dec.ts";
import { FLOWS } from "../pnl/account-pnl.ts";
import { effective } from "../pnl/lots.ts";

const isFlow = (e: LedgerEvent): boolean => FLOWS.some((f) => f === e.type);

/**
 * @param events each account's events, by account id
 * @param start the period's start (exclusive)
 * @param end the period's end or as_of (inclusive)
 * @returns the time the first P&L of the period happened, or its end when there is none yet
 */
export function firstPnlAt(
  events: ReadonlyMap<string, readonly LedgerEvent[]>,
  start: number,
  end: number,
): number {
  const times = [...events.values()].flatMap((xs) =>
    effective(xs, end)
      .filter((e) => e.venueTime > start && !isFlow(e))
      .map((e) => e.venueTime),
  );
  return times.reduce((a, t) => Math.min(a, t), end);
}

/**
 * @param events each account's events, by account id
 * @param start the period's start (exclusive)
 * @param end the period's end or as_of (inclusive)
 * @param until the last time money counts (`firstPnlAt`)
 * @param archived the accounts a reset had replaced by then
 * @returns the net money put in during (start, until]
 */
export function openingMoney(
  events: ReadonlyMap<string, readonly LedgerEvent[]>,
  start: number,
  end: number,
  until: number,
  archived: ReadonlySet<string>,
): number {
  const flows = [...events]
    .filter(([id]) => !archived.has(id))
    .flatMap(([, xs]) => effective(xs, end))
    .filter((e) => isFlow(e) && e.venueTime > start && e.venueTime <= until);
  return Math.max(num(sum(flows.map((e) => micro(e.amount)))), 0);
}

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param period the period's start and end
 * @param startCapital the capital at the period's start (Task 023)
 */
export async function lossBase(
  db: DB,
  type: AccountType,
  period: { start: number; end: number },
  startCapital: number,
): Promise<number> {
  if (startCapital > 0) return startCapital;
  const { events } = await ledgerAt(db, type, period.end);
  const until = firstPnlAt(events, period.start, period.end);
  const archived = await archivedAt(db, type, until);
  return openingMoney(events, period.start, period.end, until, archived);
}
