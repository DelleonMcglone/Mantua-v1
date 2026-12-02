/**
 * Task 023 — a period in dollars, and the currency effect.
 *
 * P&L is earned in the account's currency. In dollars:
 *
 *   starting equity × start rate + (flows + P&L) × end rate
 *     + currency effect = ending equity × end rate
 *
 * The currency effect is the starting equity revalued from the start
 * rate to the end rate. It is never part of trading P&L. Each product is
 * rounded to the millionth, and that rounding (a few millionths at most)
 * is absorbed in the currency effect so the dollar figures add exactly.
 * Without a rate at either end there is no dollar view.
 */

import type { Rate } from "../ledger/balances.ts";
import { micro, mul, type Micro } from "./dec.ts";
import type { PeriodPnl } from "./tie-out.ts";

/**
 * @param p the period in the account's currency
 * @param start the dollar rate at the period's start (Task 022), or null
 * @param end the dollar rate at its end, or null
 */
export function dollarView(p: PeriodPnl, start: Rate | null, end: Rate | null) {
  if (!start || !end)
    return {
      available: false as const,
      reason: `no dollar rate for ${p.currency} at the period's ${start ? "end" : "start"}`,
    };
  const [r0, r1] = [micro(start.usd), micro(end.usd)];
  const usd = (x: Micro): Micro => mul(x, r1);
  const startEquity = mul(p.startEquity, r0);
  const endEquity = usd(p.endEquity);
  const flows = usd(p.flows.net);
  const realized = usd(p.realized.all.total);
  const unrealizedChange = usd(p.unrealizedChange.total);
  return {
    available: true as const,
    startRate: start,
    endRate: end,
    startEquity,
    flows,
    realized,
    unrealizedChange,
    /** Trading P&L in dollars: the currency effect is not in it. */
    total: realized + unrealizedChange,
    currencyEffect: endEquity - startEquity - flows - realized - unrealizedChange,
    /** The starting equity revalued, before rounding: what the currency effect must be close to. */
    revaluation: mul(p.startEquity, r1 - r0),
    endEquity,
  };
}
