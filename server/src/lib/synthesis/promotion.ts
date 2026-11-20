/**
 * Task 008 — the pre-registered shadow-mode rule. The synthesis may be
 * recommended for shadow mode only when, on games its weights never saw,
 * (1) its calibration slope's 95% interval includes 1, and (2) it is not
 * worse than the market on log loss: the paired difference's interval
 * reaches 0 or below and its mean is at most 0.002. Pure.
 */

import type { Scorecard } from "../calibration/scorecard.ts";
import type { Paired } from "./compare.ts";

export const MAX_WORSE_LOG_LOSS = 0.002;

export interface Promotion {
  recommend: boolean;
  calibrated: boolean;
  notWorse: boolean;
  reasons: string[];
}

export function promotion(card: Scorecard, vsMarket: Paired): Promotion {
  const s = card.slope.ci;
  const calibrated = s !== null && s[0] <= 1 && s[1] >= 1;
  const d = vsMarket.logLoss;
  const notWorse = d !== null && d.lo <= 0 && d.mean <= MAX_WORSE_LOG_LOSS;
  const reasons = [
    calibrated
      ? "calibration slope interval includes 1"
      : `calibration slope interval ${s ? `[${s[0].toFixed(2)}, ${s[1].toFixed(2)}]` : "unavailable"} excludes 1`,
    notWorse
      ? "not worse than the market on log loss"
      : d
        ? `worse than the market on log loss (mean ${d.mean.toFixed(4)}, interval [${d.lo.toFixed(4)}, ${d.hi.toFixed(4)}])`
        : "no paired comparison with the market",
  ];
  return { recommend: calibrated && notWorse, calibrated, notWorse, reasons };
}
