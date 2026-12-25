/**
 * A small aid for AGENT-01 (not AGENT-01 itself, which needs account
 * access): given a budget for a period and what has been spent so far,
 * which alert thresholds are crossed and when the budget runs out at the
 * current rate.
 *
 *  - `budgetStatus` is pure arithmetic over numbers the caller supplies.
 *  - `checkModelBudget` takes the spend from the stored model usage records
 *    and raises one operator alert per threshold crossed. The budget, the
 *    thresholds and the period are the caller's; there is no default.
 *
 * Neither reads an account, a usage API or a clock. Stored spend is at list
 * price and covers only recorded calls, so it is not the provider's invoice.
 */

import type { DB } from "../../db/client.ts";
import type { OperatorAlert } from "../events/raise-once.ts";
import { alertOnce, usageTotal, type UsageTotals } from "./usage-store.ts";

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

/** One budget for one fixed period, such as a calendar month. */
export interface ModelBudget {
  /** Changing it makes this a new budget: thresholds already reached alert again. */
  budgetUsd: number;
  /** Fractions of the budget that each raise one alert; at least one. */
  thresholds: readonly number[];
  /**
   * Start and end are fixed UTC midnights, the end not included. Do not work
   * them out from the clock ("the last 30 days"): an alert is raised once per
   * period, so a window that moves would raise every alert again on each run.
   */
  periodStartMs: number;
  periodEndMs: number;
  nowMs: number;
}
export interface ModelBudgetCheck {
  status: BudgetStatus;
  /** The stored totals the status was worked out from, with the calls that have no price. */
  totals: UsageTotals;
  /**
   * The thresholds this run raised an alert for. Not one already raised, nor
   * one another run was raising at that moment: a later run asks again.
   */
  alerted: number[];
}

const DAY_MS = 86_400_000;

/**
 * "$4.99 of $10.00". Two decimals, or more where two would mislead: a small
 * amount never reads as $0.00, nor two different amounts as the same.
 */
function spentOf(spentUsd: number, budgetUsd: number): string {
  const text = (n: number, extra: number): string =>
    n.toFixed(Math.min(12, extra + (n > 0 && n < 1 ? 1 - Math.floor(Math.log10(n)) : 2)));
  let extra = 0;
  while (
    extra < 10 &&
    spentUsd !== budgetUsd &&
    Number(text(spentUsd, extra)) === Number(text(budgetUsd, extra))
  )
    extra += 1;
  return `$${text(spentUsd, extra)} of $${text(budgetUsd, extra)}`;
}

/** 0.8 as "80", 0.0001 as "0.01". */
const percent = (fraction: number): string => (fraction * 100).toFixed(10).replace(/\.?0+$/, "");

const calls = (n: number): string => `${String(n)} model call${n === 1 ? "" : "s"}`;

/**
 * Compares the period's stored spend with the budget. Each threshold
 * crossed raises one alert for this budget and period, however often and
 * however many at once this runs. A call with no price is not counted as
 * free: every alert says how many the amount leaves out, and those that may
 * have been billed raise an alert of their own at 1, 10, 100, 1000 and so on,
 * each once (a run that finds several steps passed raises only the highest).
 * @throws on an unusable budget, period, clock or threshold, before any alert
 */
export async function checkModelBudget(db: DB, b: ModelBudget): Promise<ModelBudgetCheck> {
  if (b.thresholds.length === 0) throw new Error("a budget check needs at least one threshold");
  const { budgetUsd, periodStartMs, periodEndMs, nowMs } = b;
  const thresholds = [...new Set(b.thresholds)];
  const at = { budgetUsd, periodStartMs, periodEndMs, nowMs, thresholds };
  budgetStatus({ ...at, spentUsd: 0 });
  if (periodStartMs % DAY_MS !== 0 || periodEndMs % DAY_MS !== 0)
    throw new Error("a budget period starts and ends at a fixed UTC midnight");
  const totals = await usageTotal(db, { fromMs: periodStartMs, toMs: periodEndMs });
  const spentUsd = Number(totals.costUsd ?? "0");
  const status = budgetStatus({ ...at, spentUsd });

  const day = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  const period = `${day(periodStartMs)} to ${day(periodEndMs)} UTC`;
  const leftOut =
    totals.unpricedCalls > 0
      ? [`${calls(totals.unpricedCalls)} had no price and are not in this amount`]
      : [];
  const key = (what: string): string =>
    ["budget", budgetUsd, periodStartMs, periodEndMs, what].join("|");
  const alerted: number[] = [];
  for (const t of status.crossed) {
    const urgent = status.level === "critical" || status.level === "exhausted";
    const alert: OperatorAlert = {
      priority: urgent ? "high" : "medium",
      title: `${urgent ? "High" : "Medium"} priority: model spend has reached ${percent(t)}% of its budget`,
      happened: [`${spentOf(spentUsd, budgetUsd)} spent at list price, ${period}`, ...leftOut],
      affects: ["the model budget for this period"],
      mantuaDid: ["raised this alert; no model call is stopped by it"],
    };
    if ((await alertOnce(db, key(`threshold ${String(t)}`), alert, nowMs)) === "raised")
      alerted.push(t);
  }
  if (totals.unpricedBillable > 0) {
    const step = 10 ** (String(totals.unpricedBillable).length - 1);
    await alertOnce(
      db,
      key(`unpriced ${String(step)}`),
      {
        priority: "medium",
        title: "Medium priority: some model calls have no price",
        happened: [
          `${calls(totals.unpricedBillable)} that may have been billed had no known price, ${period}`,
          "the model is not in the price list, or the answer or its token counts could not be read",
        ],
        affects: ["the model budget for this period: spend is higher than the stored total"],
        mantuaDid: ["kept the records without a cost"],
      },
      nowMs,
    );
  }
  return { status, totals, alerted };
}
