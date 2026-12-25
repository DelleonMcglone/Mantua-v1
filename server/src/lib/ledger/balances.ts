/**
 * Task 022 — balances derived from the ledger, for one account at a time.
 *
 *   cash                 the sum of every event's amount: what the venue holds
 *   locked in orders     collateral behind resting orders, as the venue
 *                        reports it (Mantua places none, so 0 unless told)
 *   locked in positions  the cost basis of open positions (Task 023's
 *                        lots under the lot method in force)
 *   pending settlement   the cost basis of positions whose market has
 *                        closed and not yet paid
 *   available            cash − locked in orders, never below zero
 *
 * Amounts are in the account's currency. A dollar value is given only
 * with a rate: the account is in dollars, the owner has set the
 * stablecoin equal to a dollar, or a rate was recorded; each comes with
 * its source and time. An archived paper account's own figures are given,
 * but its cash is in no total: it can never be traded with. Paper and live are never added together. Pure.
 */

import { micro, num, sum } from "../pnl/dec.ts";
import type { LotMethod } from "../pnl/lots.ts";
import { asOf } from "./events.ts";
import { held, positionsAt } from "./positions.ts";
import type { Account, AccountType, LedgerEvent } from "./types.ts";

/** One recorded conversion rate: dollars per unit of the currency. */
export interface Rate {
  currency: string;
  usd: number;
  source: string;
  at: number;
}
export interface RateOpts {
  rates?: readonly Rate[];
  treatAsUsd?: readonly string[];
}
const r6 = (x: number): number => Math.round(x * 1e6) / 1e6 + 0;

/** The dollar rate of a currency at a time, with its source, or null when none applies. */
export function usdRate(currency: string, t: number, o: RateOpts = {}): Rate | null {
  if (currency === "USD") return { currency, usd: 1, source: "the account is in dollars", at: t };
  if (o.treatAsUsd?.includes(currency))
    return { currency, usd: 1, source: "owner setting: counted as equal to one dollar", at: t };
  return (
    [...(o.rates ?? [])]
      .filter((r) => r.currency === currency && r.at <= t)
      .sort((a, b) => b.at - a.at)
      .at(0) ?? null
  );
}

/**
 * @param account the account
 * @param events its events
 * @param t the time to derive at (unix ms)
 * @param o closed markets (Task 013), the venue's locked order collateral, the rates, the lot method (FIFO when not given), and whether the account is archived at t
 */
export function balancesAt(
  account: Account,
  events: readonly LedgerEvent[],
  t: number,
  o: RateOpts & {
    closed?: ReadonlySet<string>;
    lockedInOrders?: number;
    method?: LotMethod;
    archived?: boolean;
  } = {},
) {
  const mine = asOf(events, t).filter((e) => e.accountId === account.id);
  const cash = r6(mine.reduce((a, e) => a + e.amount, 0));
  const positions = held(positionsAt(mine, t, o.closed, o.method));
  const cost = (status: string) =>
    num(sum(positions.filter((p) => p.status === status).map((p) => micro(p.costBasis))));
  const lockedInOrders = o.lockedInOrders ?? 0;
  const available = r6(Math.max(cash - lockedInOrders, 0));
  const rate = usdRate(account.currency, t, o);
  return {
    accountId: account.id,
    accountType: account.type,
    venue: account.venue,
    currency: account.currency,
    /** Replaced by a reset: what it has is not capital (`archived.ts`). */
    archived: o.archived ?? false,
    asOf: t,
    cash,
    lockedInOrders,
    lockedInPositions: cost("open"),
    pendingSettlement: cost("pending settlement"),
    available,
    /** The conversion used, or null: without one, no dollar value is given. */
    usdRate: rate,
    cashUsd: rate ? r6(cash * rate.usd) : null,
    availableUsd: rate ? r6(available * rate.usd) : null,
    estimatedFees: mine.filter((e) => e.estimated).length,
  };
}
export type Balances = ReturnType<typeof balancesAt>;

/**
 * Balances of one account type added by currency. Paper and live are
 * never combined: the type is required and only its accounts are counted.
 * Cash and available leave archived accounts out; what they still hold is in.
 * @param all balances of any accounts
 * @param type paper or live
 */
export function totalsByType(all: readonly Balances[], type: AccountType) {
  const mine = all.filter((b) => b.accountType === type);
  const currencies = [...new Set(mine.map((b) => b.currency))].sort();
  const sum = (bs: readonly Balances[], f: (b: Balances) => number) =>
    r6(bs.reduce((a, b) => a + f(b), 0));
  const active = (bs: readonly Balances[]) => bs.filter((b) => !b.archived);
  const convertible = mine.every((b) => b.usdRate !== null);
  return {
    accountType: type,
    accounts: mine.length,
    archivedAccounts: mine.length - active(mine).length,
    byCurrency: currencies.map((c) => {
      const bs = mine.filter((b) => b.currency === c);
      return {
        currency: c,
        cash: sum(active(bs), (b) => b.cash),
        lockedInOrders: sum(active(bs), (b) => b.lockedInOrders),
        lockedInPositions: sum(bs, (b) => b.lockedInPositions),
        pendingSettlement: sum(bs, (b) => b.pendingSettlement),
        /** The part of the two figures above held by archived accounts: not capital. */
        inArchivedAccounts: sum(
          bs.filter((b) => b.archived),
          (b) => b.lockedInPositions + b.pendingSettlement,
        ),
        available: sum(active(bs), (b) => b.available),
      };
    }),
    /** Null when any account's currency has no dollar rate: a partial dollar total is not shown. */
    cashUsd: convertible ? sum(active(mine), (b) => b.cashUsd ?? 0) : null,
    availableUsd: convertible ? sum(active(mine), (b) => b.availableUsd ?? 0) : null,
  };
}
