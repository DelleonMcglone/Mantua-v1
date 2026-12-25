/**
 * Task 026 — what the loss limits have recognized of the open positions
 * (finding SF-017). Task 023's P&L puts a holding back at its cost once its
 * market has closed or nobody buys it, and books a payout after it was stored.
 * The founder's two decisions of 2026-12-24 say what the loss limits count:
 *
 *   gains   an unrealized gain offsets no loss without a price somebody
 *           offers now or a stored payout
 *   losses  each loss is recognized once, in the period it was learned in; a
 *           later settlement, payout or void recognizes only what is left
 *
 * So a holding's recognized gain or loss at a time is:
 *
 *   - its stored payout or its exit value now, less its basis, where it has one;
 *   - otherwise what had been recognized when the period began, for the part
 *     still held, or less when the market or the final score has shown less.
 *     Buyers leaving is then no new loss, and what they last bid no new gain.
 *
 * A period counts the change from its start to its end, and starts from the
 * figure the one before it ended on. Its days (weeks, seasons) therefore add
 * up to the position's final result. Read-only.
 */

import type { DB } from "../../db/client.ts";
import type { AccountType } from "../ledger/types.ts";
import { accountPnl, type AccountPnl } from "../pnl/account-pnl.ts";
import { sum, ZERO, type Micro } from "../pnl/dec.ts";
import { accountInputs } from "../pnl/inputs-read.ts";
import type { LotMethod } from "../pnl/lots.ts";
import { periodAt, type PeriodKind } from "../pnl/periods.ts";
import type { PositionPnl } from "../pnl/position-pnl.ts";

/** An account's recognized gain or loss on each open position, by contract. */
export type Recognized = ReadonlyMap<string, Micro>;
interface State {
  at: number;
  account: AccountPnl;
}

/** The part of what was recognized earlier that belongs to the contracts still held. */
function kept(before: Micro, was: PositionPnl, now: PositionPnl): Micro {
  const closed = sum(now.realizedEvents.filter((c) => c.at > was.asOf).map((c) => c.quantity));
  const left = was.open.quantity - closed;
  return left > ZERO && was.open.quantity > ZERO ? (before * left) / was.open.quantity : ZERO;
}

/**
 * @param states one account at each period boundary in time order, the last one the time asked about
 * @returns what is recognized of each open position at the last state
 */
export function recognizedAt(states: readonly State[]): Recognized {
  let before: Recognized = new Map();
  let last: AccountPnl | null = null;
  for (const { account } of states) {
    const next = new Map<string, Micro>();
    for (const { contractId, pnl } of account.positions) {
      if (pnl.open.quantity <= ZERO) continue;
      const was = last?.positions.find((p) => p.contractId === contractId)?.pnl;
      const carried = was ? kept(before.get(contractId) ?? ZERO, was, pnl) : ZERO;
      const { firm, most } = pnl.recognize;
      next.set(contractId, firm ?? (most < carried ? most : carried));
    }
    before = next;
    last = account;
  }
  return before;
}

/** What the limits recognize of an account beyond the unrealized P&L its equity carries. */
export const beyondPnl = (a: AccountPnl, r: Recognized): Micro =>
  sum([...r.values()]) - a.unrealized.exit.total;

/**
 * The same as capital at the start of a period: a gain with no price and no
 * payout is no capital, so such a holding counts at its basis at most.
 */
export const capitalBeyondPnl = (a: AccountPnl, r: Recognized): Micro =>
  sum(
    a.positions.map(({ contractId, pnl }) => {
      const x = r.get(contractId) ?? ZERO;
      return pnl.recognize.firm === null && x > ZERO ? ZERO : x;
    }),
  ) - a.unrealized.exit.total;

/** Whether what an account had recognized earlier still matters: a holding with no price and no payout. */
const needsEarlier = (a: AccountPnl, start: number): boolean =>
  a.positions.some(
    ({ pnl }) =>
      pnl.open.quantity > ZERO &&
      pnl.recognize.firm === null &&
      pnl.lots.some((l) => l.openedAt <= start),
  );

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param kind day, NFL week or season
 * @param start the period's start
 * @returns by account: its states at the period's start and, as far back as they matter, at the
 *   starts before it, in time order; and the accounts archived at the start
 */
export async function statesUntil(
  db: DB,
  type: AccountType,
  kind: PeriodKind,
  start: number,
  method: LotMethod,
) {
  const out = new Map<string, State[]>();
  let archived: ReadonlySet<string> | null = null;
  for (let at = start, more = true; more; at = periodAt(kind, at - 1).start) {
    const read = await accountInputs(db, type, at, method);
    archived ??= read.archived;
    more = false;
    const earlier = periodAt(kind, at - 1).start;
    for (const input of read.inputs) {
      const states = out.get(input.account.id) ?? [];
      if (states.length > 0 && !needsEarlier(states[0].account, at)) continue;
      const account = accountPnl(input);
      out.set(input.account.id, [{ at, account }, ...states]);
      more ||= needsEarlier(account, earlier);
    }
  }
  return { states: out, archived: archived ?? new Set<string>() };
}
