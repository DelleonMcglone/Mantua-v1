/**
 * Task 007 — the pre-registered verdict rules (docs/evaluation-plan-007.md),
 * applied in order to one model at one decision time on the vault:
 *   1. fewer games with a market than the minimum → "insufficient data";
 *   2. encompassing coefficient > 0 AND out-of-sample combination gain < 0,
 *      both with BH-adjusted p ≤ α → "adds information beyond market";
 *   3. the model's own forecasts worse than the market's per game, with
 *      BH-adjusted two-sided p ≤ α → "market is more reliable";
 *   4. otherwise → "no measurable information".
 * Pure.
 */

export type EvidenceVerdict =
  | "insufficient data"
  | "adds information beyond market"
  | "market is more reliable"
  | "no measurable information";

export interface VerdictInput {
  n: number;
  minN: number;
  /** BH-adjusted one-sided p of the encompassing coefficient. */
  encompassingQ: number;
  /** BH-adjusted one-sided p of the combination log-loss gain, and its mean. */
  gainQ: number;
  gainMean: number;
  /** BH-adjusted two-sided p of model − market log loss, and its mean. */
  pairedQ: number;
  pairedMean: number;
  alpha?: number;
}

export function evidenceVerdict(v: VerdictInput): EvidenceVerdict {
  const a = v.alpha ?? 0.05;
  if (v.n < v.minN) return "insufficient data";
  if (v.encompassingQ <= a && v.gainQ <= a && v.gainMean < 0)
    return "adds information beyond market";
  if (v.pairedQ <= a && v.pairedMean > 0) return "market is more reliable";
  return "no measurable information";
}
