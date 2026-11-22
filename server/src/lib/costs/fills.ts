/**
 * Task 016 — predicted against actual costs of a real fill, ready for the
 * paper-trading and execution tasks: each fill records the costs object
 * estimated at the decision and what was actually paid, and the comparison
 * is per component. `fillBias` reports the mean difference per contract
 * and raises an alert when actual costs exceed predictions by more than
 * ALERT_EXCESS_PER_CONTRACT on average over at least ALERT_MIN_FILLS
 * fills. Pure; nothing here places or records an order.
 */

import type { Alert } from "../alerts.ts";
import type { Costs } from "./types.ts";

/** Half a cent per contract, on average, over at least 30 fills. */
export const ALERT_EXCESS_PER_CONTRACT = 0.005;
export const ALERT_MIN_FILLS = 30;

export interface ActualFill {
  contracts: number;
  averagePrice: number;
  feesUsd: number;
  otherUsd: number;
  /** The mid at the decision time the estimate was made for. */
  decisionMid: number;
}

const r5 = (x: number): number => Math.round(x * 100_000) / 100_000 + 0;

/**
 * @param predicted the costs object estimated at the decision
 * @param actual what the fill paid
 * @returns per contract: predicted, actual and actual − predicted, by component
 */
export function compareFill(predicted: Costs, actual: ActualFill) {
  const p = (name: string) => predicted.components.find((c) => c.name === name)?.perContract ?? 0;
  const row = (component: string, pred: number, act: number) => ({
    component,
    predicted: r5(pred),
    actual: r5(act),
    excess: r5(act - pred),
  });
  const price = actual.averagePrice - actual.decisionMid;
  const rows = [
    // the fill price over the decision mid holds spread, impact and the realized delay together
    row("price over mid (spread + impact + delay)", p("spread") + p("impact") + p("delay"), price),
    row("fees", p("fees"), actual.feesUsd / actual.contracts),
    row("other", p("other"), actual.otherUsd / actual.contracts),
  ];
  const total = row(
    "total",
    predicted.totalPerContract,
    price + (actual.feesUsd + actual.otherUsd) / actual.contracts,
  );
  return {
    venue: predicted.venue,
    contractId: predicted.contractId,
    contracts: actual.contracts,
    rows,
    total,
  };
}

/**
 * @param comparisons fills compared with `compareFill`
 * @returns the mean excess per contract and the alert, when the threshold is crossed
 */
export function fillBias(comparisons: readonly ReturnType<typeof compareFill>[]): {
  n: number;
  meanExcessPerContract: number | null;
  alerts: Alert[];
} {
  const n = comparisons.length;
  if (n === 0) return { n, meanExcessPerContract: null, alerts: [] };
  const mean = r5(comparisons.reduce((a, c) => a + c.total.excess, 0) / n);
  const over = n >= ALERT_MIN_FILLS && mean > ALERT_EXCESS_PER_CONTRACT;
  return {
    n,
    meanExcessPerContract: mean,
    alerts: over
      ? [
          {
            id: "execution-costs-above-estimate",
            severity: "warn",
            title: "Actual execution costs exceed the estimates",
            detail: `Over ${String(n)} fills, actual costs exceed predictions by ${String(mean)} per contract on average (threshold ${String(ALERT_EXCESS_PER_CONTRACT)}).`,
            runbook: "docs/tasks/016-transaction-costs.md",
          },
        ]
      : [],
  };
}
