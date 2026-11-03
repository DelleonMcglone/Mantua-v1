/**
 * Task 087 (D-134) — the promotion criteria for a shadow model, written
 * BEFORE the prospective sample exists. Versioned so a later change is
 * visible as a change. A shadow model is proposed for promotion only when
 * every line below holds on settled, pregame, paired games; the report
 * prints each line's status and never adjusts a threshold to fit.
 */

export const PROMOTION_CRITERIA_VERSION = "2026-11-03.1";

export const PROMOTION_CRITERIA = {
  version: PROMOTION_CRITERIA_VERSION,
  /** Settled pregame games where both the shadow and the legacy view exist. */
  minPairedGames: 120,
  /** Shadow Brier must beat legacy by at least this much. */
  minBrierImprovement: 0.005,
  /** …and the 95% bootstrap interval of the paired difference must exclude zero. */
  intervalMustExcludeZero: true,
  /** Log loss must also be better (no worse than this margin). */
  maxLogLossRegression: 0,
  /** No subgroup (home favourite, home underdog, away favourite, away underdog) may be worse than legacy by more than this. */
  maxSubgroupRegression: 0.01,
  /** Mean |predicted − observed| across probability bins must not exceed legacy's. */
  calibrationErrorMustNotWorsen: true,
  /** Minimum settled games per subgroup for the subgroup rule to apply. */
  minSubgroupGames: 20,
} as const;

export interface CriterionStatus {
  name: string;
  required: string;
  observed: string;
  met: boolean | null;
}

export interface PromotionStatus {
  version: string;
  allMet: boolean;
  criteria: CriterionStatus[];
}
