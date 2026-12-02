/**
 * Task 014 — the EV interval's shape and its label. The interval comes from
 * Task 015's uncertainty module (the 95% interval of the joint simulation);
 * this file has no interval code. Labels:
 *  - `positive` only when the whole interval is above zero AND the 008
 *    evidence flag is true;
 *  - `negative` when the whole interval is below zero;
 *  - `inconclusive` otherwise;
 *  - `no approved signal` whenever the probability is the market
 *    consensus, whatever the numbers say.
 * Pure.
 */

import type { Uncertainty } from "../uncertainty/types.ts";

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
  /** Task 015's uncertainty object: central, 50/80/95% intervals, sources, driver, narrowing. */
  uncertainty: Uncertainty;
}

/**
 * @param source where the probability came from
 * @param iv the EV interval
 * @param evidence the Task 008 evidence flag
 */
export function evLabel(
  source: "signal" | "consensus",
  iv: Pick<EvInterval, "low" | "high">,
  evidence: boolean,
): EvLabel {
  if (source === "consensus") return "no approved signal";
  if (iv.low > 0 && evidence) return "positive";
  if (iv.high < 0) return "negative";
  return "inconclusive";
}
