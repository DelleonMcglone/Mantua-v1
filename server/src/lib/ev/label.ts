/**
 * Task 014 — the EV interval and its label. The interval is EV at the low,
 * central and high payout probability (from the signal's Task 008
 * interval), at the same fill. Labels:
 *  - `positive` only when the whole interval is above zero AND the 008
 *    evidence flag is true;
 *  - `negative` when the whole interval is below zero;
 *  - `inconclusive` otherwise;
 *  - `no approved signal` whenever the probability is the market
 *    consensus, whatever the numbers say.
 * Pure.
 */

import { evAtFill, type PayoutInputs } from "./formula.ts";

export type EvLabel =
  | "positive"
  | "inconclusive"
  | "negative"
  | "no approved signal"
  | "not evaluable";

export interface EvInterval {
  low: number;
  central: number;
  high: number;
  /** The payout probability at which EV is zero at this fill. */
  breakEven: number;
  /** How far the interval's low payout probability sits above break-even (negative: below). */
  lowMinusBreakEven: number;
}

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;

/**
 * @param payout the payout probability interval (low, central, high)
 * @param pay void probability and refund rule
 * @param averagePrice the average fill price
 */
export function evInterval(
  payout: { low: number; central: number; high: number },
  pay: Omit<PayoutInputs, "payoutProbability">,
  averagePrice: number,
): EvInterval {
  const at = (p: number) =>
    evAtFill({ ...pay, payoutProbability: p }, { averagePrice, filledContracts: 1 });
  const lo = at(payout.low);
  return {
    low: lo.perContract,
    central: at(payout.central).perContract,
    high: at(payout.high).perContract,
    breakEven: lo.breakEvenPayoutProbability,
    lowMinusBreakEven: r4(payout.low - lo.breakEvenPayoutProbability),
  };
}

/**
 * @param source where the probability came from
 * @param iv the EV interval
 * @param evidence the Task 008 evidence flag
 */
export function evLabel(
  source: "signal" | "consensus",
  iv: EvInterval,
  evidence: boolean,
): EvLabel {
  if (source === "consensus") return "no approved signal";
  if (iv.low > 0 && evidence) return "positive";
  if (iv.high < 0) return "negative";
  return "inconclusive";
}
