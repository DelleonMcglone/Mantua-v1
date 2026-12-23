/**
 * A small aid for AGENT-01 (not AGENT-01 itself, which needs account
 * access): given a budget for a period and what has been spent so far,
 * which alert thresholds are crossed and when the budget runs out at the
 * current rate. Pure arithmetic over numbers the caller supplies; it
 * reads no account, no usage API and no clock.
 */

export interface BudgetInput {
  budgetUsd: number;
  spentUsd: number;
  periodStartMs: number;
  periodEndMs: number;
  nowMs: number;
  /** Fractions of the budget that raise an alert, e.g. 0.5, 0.8, 0.95. */
  thresholds?: readonly number[];
}
export interface BudgetStatus {
  level: "ok" | "warning" | "critical" | "exhausted";
  fractionUsed: number;
  remainingUsd: number;
  /** The thresholds reached, ascending. */
  crossed: number[];
  /**
   * When the budget runs out at the rate so far; null when nothing is
   * being spent or too little of the period has passed to measure a rate.
   */
  projectedExhaustionMs: number | null;
  /** True when that is before the period ends. */
  exhaustsBeforePeriodEnd: boolean;
}

export const DEFAULT_THRESHOLDS: readonly number[] = [0.5, 0.8, 0.95];
/**
 * A threshold counts as reached within this much: 2.4 of 3 is 80%, though
 * the division gives 0.7999999999999999. The error is toward alerting.
 */
export const FRACTION_EPSILON = 1e-9;
/**
 * No projection before this fraction of the period has passed: a rate
 * measured over the first minute says nothing about the month.
 */
export const MIN_PROJECTION_ELAPSED_FRACTION = 0.01;

const finite = (...xs: number[]): boolean => xs.every((x) => Number.isFinite(x));

/**
 * @returns the alert state
 * @throws on a budget, spend, period, clock or threshold that is not a
 *   usable finite number (a NaN clock or threshold raises no alert, so it
 *   is refused, not read as "ok")
 */
export function budgetStatus(input: BudgetInput): BudgetStatus {
  const { budgetUsd, spentUsd, periodStartMs, periodEndMs, nowMs } = input;
  if (!finite(budgetUsd, spentUsd) || !(budgetUsd > 0) || !(spentUsd >= 0))
    throw new Error("budget must be positive, spend ≥ 0, both finite");
  if (
    !finite(periodStartMs, periodEndMs, nowMs) ||
    !(periodEndMs > periodStartMs) ||
    !(nowMs >= periodStartMs)
  )
    throw new Error("the period must have started and must end after it starts");
  const thresholds = [...(input.thresholds ?? DEFAULT_THRESHOLDS)].sort((a, b) => a - b);
  if (!thresholds.every((t) => Number.isFinite(t) && t > 0 && t <= 1))
    throw new Error("a threshold is a fraction of the budget: above 0, at most 1");
  const fractionUsed = spentUsd / budgetUsd;
  const reached = (t: number): boolean => fractionUsed >= t - FRACTION_EPSILON;
  const crossed = thresholds.filter(reached);
  const periodMs = periodEndMs - periodStartMs;
  const elapsedMs = Math.min(nowMs, periodEndMs) - periodStartMs;
  const projectedExhaustionMs = reached(1)
    ? nowMs
    : spentUsd > 0 && elapsedMs >= periodMs * MIN_PROJECTION_ELAPSED_FRACTION
      ? Math.round(periodStartMs + (elapsedMs * budgetUsd) / spentUsd)
      : null;
  const exhaustsBeforePeriodEnd =
    projectedExhaustionMs !== null && projectedExhaustionMs < periodEndMs;
  const top = thresholds.at(-1);
  const level = reached(1)
    ? "exhausted"
    : (top !== undefined && reached(top)) || (crossed.length > 0 && exhaustsBeforePeriodEnd)
      ? "critical"
      : crossed.length > 0 || exhaustsBeforePeriodEnd
        ? "warning"
        : "ok";
  return {
    level,
    fractionUsed,
    remainingUsd: Math.max(0, budgetUsd - spentUsd),
    crossed,
    projectedExhaustionMs,
    exhaustsBeforePeriodEnd,
  };
}
