/**
 * Task 023 — the breakdown every P&L figure carries, and its one rule:
 *
 *   total = trading result − fees − execution cost
 *
 *   trading result  the result before fees and execution: what was
 *                   received or what the position is worth, less its
 *                   cost measured at the decision-time mid where the
 *                   trade is linked to a Task 020 call (at the fill price
 *                   where it is not)
 *   fees            the ledger's fees, opening and closing, less refunds
 *   execution cost  for a linked trade, what the fill cost above the
 *                   decision-time mid; zero where there is no link
 *
 * Currency effects are never in these parts: they are reported apart, in
 * the dollar view of a period. All amounts are exact micro-units.
 */

import { num, ZERO, type Micro } from "./dec.ts";

export interface Parts {
  trading: Micro;
  fees: Micro;
  execution: Micro;
  total: Micro;
}
export const NONE: Parts = { trading: ZERO, fees: ZERO, execution: ZERO, total: ZERO };

/**
 * @param value what was received, or what the holding is worth
 * @param cost what the quantity cost at the fill, before fees
 * @param fees the fees on it
 * @param execution the part of the cost that was paid above the decision-time mid
 */
export function parts(value: Micro, cost: Micro, fees: Micro, execution: Micro): Parts {
  const trading = value - (cost - execution);
  return { trading, fees, execution, total: trading - fees - execution };
}

export const add = (a: Parts, b: Parts): Parts => ({
  trading: a.trading + b.trading,
  fees: a.fees + b.fees,
  execution: a.execution + b.execution,
  total: a.total + b.total,
});
export const less = (a: Parts, b: Parts): Parts => ({
  trading: a.trading - b.trading,
  fees: a.fees - b.fees,
  execution: a.execution - b.execution,
  total: a.total - b.total,
});
export const addAll = (xs: readonly Parts[]): Parts => xs.reduce(add, NONE);
/** Whether the parts add up to the total exactly. */
export const adds = (p: Parts): boolean => p.total === p.trading - p.fees - p.execution;

/** The parts as plain numbers, for output. */
export const shown = (p: Parts) => ({
  tradingResult: num(p.trading),
  fees: num(p.fees),
  executionCost: num(p.execution),
  total: num(p.total),
});
