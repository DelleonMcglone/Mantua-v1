/**
 * Task 023 — two basic return measures. Both are ratios, not money.
 *
 *   simple         total P&L ÷ capital, where capital is the starting
 *                  equity plus the net money added during the period. It
 *                  answers "what did the money I put in earn", and a
 *                  deposit late in the period lowers it.
 *   time-weighted  the period is cut at every deposit, withdrawal,
 *                  transfer and adjustment. Each piece's return is its
 *                  ending equity (just before the flow) ÷ its starting
 *                  equity (just after the previous flow), and the pieces
 *                  are multiplied together. Money moving in or out does
 *                  not distort it.
 *
 * Detailed attribution belongs to the later performance task. Pure.
 */

import type { Micro } from "./dec.ts";

const r6 = (x: number): number => Math.round(x * 1e6) / 1e6 + 0;

/**
 * @param pnl the period's total P&L
 * @param startEquity equity at the period's start
 * @param netFlows deposits − withdrawals + transfers + adjustments in the period
 * @returns P&L ÷ capital, or null when there was no capital
 */
export function simpleReturn(pnl: Micro, startEquity: Micro, netFlows: Micro): number | null {
  const capital = startEquity + (netFlows > 0n ? netFlows : 0n);
  return capital > 0n ? r6(Number(pnl) / Number(capital)) : null;
}

/**
 * @param startEquity equity at the period's start
 * @param flows each flow in time order: the equity just before it, and its signed amount
 * @param endEquity equity at the period's end
 * @returns the time-weighted return, or null when no piece began with capital
 */
export function timeWeightedReturn(
  startEquity: Micro,
  flows: readonly { equityBefore: Micro; amount: Micro }[],
  endEquity: Micro,
): number | null {
  let growth = 1;
  let pieces = 0;
  let begin = startEquity;
  for (const f of [...flows, { equityBefore: endEquity, amount: 0n }]) {
    if (begin > 0n) {
      growth *= Number(f.equityBefore) / Number(begin);
      pieces += 1;
    }
    begin = f.equityBefore + f.amount;
  }
  return pieces > 0 ? r6(growth - 1) : null;
}
