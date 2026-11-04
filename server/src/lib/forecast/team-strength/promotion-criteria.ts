/**
 * Task 087 (D-134) — the promotion criteria for a shadow model, written
 * BEFORE the prospective sample exists. Versioned so a later change is
 * visible as a change. A shadow model is proposed for promotion only when
 * every line below holds on settled, pregame, paired games; the report
 * prints each line's status and never adjusts a threshold to fit.
 *
 * `evaluatePromotion` is the one place the lines are judged (Task 088):
 * the report feeds it the best-available pairs and the equal-information
 * pairs alike, so both blocks are read against the same thresholds.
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

/** What the report measured on one set of paired games. */
export interface PromotionEvidence {
  paired: number;
  /** Mean of per-game (shadow − legacy) Brier; negative favours shadow. */
  pairedBrierDiff: number | null;
  pairedBrierCi95: [number, number] | null;
  shadowLogLoss: number | null;
  legacyLogLoss: number | null;
  subgroups: readonly { n: number; shadowBrier: number | null; legacyBrier: number | null }[];
  /** Mean |predicted − observed| across bins, bps. */
  shadowCalibrationError: number | null;
  legacyCalibrationError: number | null;
}

export function evaluatePromotion(e: PromotionEvidence): PromotionStatus {
  const C = PROMOTION_CRITERIA;
  const d = e.pairedBrierDiff;
  const ci = e.pairedBrierCi95;
  const ll =
    e.shadowLogLoss !== null && e.legacyLogLoss !== null ? e.shadowLogLoss - e.legacyLogLoss : null;
  const worstSub = e.subgroups
    .filter((s) => s.n >= C.minSubgroupGames && s.shadowBrier !== null && s.legacyBrier !== null)
    .map((s) => (s.shadowBrier as number) - (s.legacyBrier as number));
  const cal =
    e.shadowCalibrationError !== null && e.legacyCalibrationError !== null
      ? { shadow: e.shadowCalibrationError, legacy: e.legacyCalibrationError }
      : null;
  const criteria: CriterionStatus[] = [
    {
      name: "paired settled games",
      required: `≥ ${String(C.minPairedGames)}`,
      observed: String(e.paired),
      met: e.paired >= C.minPairedGames,
    },
    {
      name: "Brier improvement (legacy − shadow)",
      required: `≥ ${String(C.minBrierImprovement)}`,
      observed: d === null ? "—" : (-d).toFixed(4),
      met: d === null ? null : -d >= C.minBrierImprovement,
    },
    {
      name: "95% interval of paired difference excludes zero",
      required: "yes",
      observed: ci ? `[${ci[0].toFixed(4)}, ${ci[1].toFixed(4)}]` : "—",
      met: ci ? ci[1] < 0 : null,
    },
    {
      name: "log loss no worse",
      required: `shadow − legacy ≤ ${String(C.maxLogLossRegression)}`,
      observed: ll === null ? "—" : ll.toFixed(4),
      met: ll === null ? null : ll <= C.maxLogLossRegression,
    },
    {
      name: "no subgroup worse than legacy",
      required: `max regression ≤ ${String(C.maxSubgroupRegression)} (n ≥ ${String(C.minSubgroupGames)})`,
      observed: worstSub.length ? Math.max(...worstSub).toFixed(4) : "no subgroup large enough",
      met: worstSub.length ? Math.max(...worstSub) <= C.maxSubgroupRegression : null,
    },
    {
      name: "calibration error no worse",
      required: "shadow ≤ legacy",
      observed: cal
        ? `${(cal.shadow / 100).toFixed(1)} vs ${(cal.legacy / 100).toFixed(1)} pts`
        : "—",
      met: cal ? cal.shadow <= cal.legacy : null,
    },
  ];
  return { version: C.version, allMet: criteria.every((c) => c.met === true), criteria };
}
