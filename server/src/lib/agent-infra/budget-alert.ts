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
  /** When the budget runs out at the rate so far; null when nothing is being spent. */
  projectedExhaustionMs: number | null;
  /** True when that is before the period ends. */
  exhaustsBeforePeriodEnd: boolean;
}

export const DEFAULT_THRESHOLDS: readonly number[] = [0.5, 0.8, 0.95];

/** @returns the alert state; throws on a budget or period that is not usable */
export function budgetStatus(input: BudgetInput): BudgetStatus {
  const { budgetUsd, spentUsd, periodStartMs, periodEndMs, nowMs } = input;
  if (!(budgetUsd > 0) || !(spentUsd >= 0)) throw new Error("budget must be positive, spend ≥ 0");
  if (!(periodEndMs > periodStartMs) || nowMs < periodStartMs)
    throw new Error("the period must have started and must end after it starts");
  const thresholds = [...(input.thresholds ?? DEFAULT_THRESHOLDS)].sort((a, b) => a - b);
  const fractionUsed = spentUsd / budgetUsd;
  const crossed = thresholds.filter((t) => fractionUsed >= t);
  const elapsedMs = Math.min(nowMs, periodEndMs) - periodStartMs;
  const projectedExhaustionMs =
    spentUsd >= budgetUsd
      ? nowMs
      : spentUsd > 0 && elapsedMs > 0
        ? Math.round(periodStartMs + (elapsedMs * budgetUsd) / spentUsd)
        : null;
  const exhaustsBeforePeriodEnd =
    projectedExhaustionMs !== null && projectedExhaustionMs < periodEndMs;
  const top = thresholds.at(-1);
  const level =
    fractionUsed >= 1
      ? "exhausted"
      : (top !== undefined && fractionUsed >= top) ||
          (crossed.length > 0 && exhaustsBeforePeriodEnd)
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
