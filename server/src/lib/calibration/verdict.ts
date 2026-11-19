/**
 * Task 006 — the calibration verdict, read from intervals alone.
 *
 *   fewer than MIN_GAMES_FOR_VERDICT games, or no slope interval
 *                                   → "insufficient data"
 *   slope interval entirely below 1 → "overconfident" (forecasts too extreme)
 *   slope interval entirely above 1 → "underconfident" (too timid)
 *   otherwise                       → "well calibrated"
 * The intercept is reported beside it, not folded in: an interval above 0
 * means home teams won more often than forecast ("under-rates home"),
 * below 0 the reverse. The intervals are the bootstrap percentile ones.
 * Pure.
 */

export const MIN_GAMES_FOR_VERDICT = 200;

export type CalibrationVerdictName =
  | "insufficient data"
  | "overconfident"
  | "underconfident"
  | "well calibrated";

export interface CalibrationVerdict {
  verdict: CalibrationVerdictName;
  homeBias: "under-rates home" | "over-rates home" | null;
  reason: string;
}

type Ci = readonly [number, number] | null;
const fmt = (c: readonly [number, number]) => `[${c[0].toFixed(2)}, ${c[1].toFixed(2)}]`;

/**
 * @param n games scored
 * @param slopeCi bootstrap 95% interval of the slope
 * @param interceptCi bootstrap 95% interval of the intercept
 */
export function calibrationVerdict(n: number, slopeCi: Ci, interceptCi: Ci): CalibrationVerdict {
  const homeBias =
    interceptCi && interceptCi[0] > 0
      ? "under-rates home"
      : interceptCi && interceptCi[1] < 0
        ? "over-rates home"
        : null;
  if (n < MIN_GAMES_FOR_VERDICT || !slopeCi)
    return {
      verdict: "insufficient data",
      homeBias: null,
      reason: `${String(n)} games; a verdict needs ${String(MIN_GAMES_FOR_VERDICT)} and a slope interval`,
    };
  const verdict: CalibrationVerdictName =
    slopeCi[1] < 1 ? "overconfident" : slopeCi[0] > 1 ? "underconfident" : "well calibrated";
  return { verdict, homeBias, reason: `slope 95% interval ${fmt(slopeCi)} on ${String(n)} games` };
}
