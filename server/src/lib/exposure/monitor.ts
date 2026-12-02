/**
 * Task 024 — what exposure monitoring alerts on. Each alert names the
 * positions involved. Nothing is ordered and nothing is rebalanced: a
 * breach is reported, never acted on.
 *
 *   a limit past the warning level        warn
 *   a limit breached                      critical
 *   too much capital on one factor,       warn (thresholds in
 *   signal, team or venue                 docs/exposure/settings.json)
 *   correlated bad-week loss over the     critical
 *   weekly risk budget
 *
 * "Unattributed" is not a factor and does not alert as one. Pure.
 */

import type { LimitUse } from "./allocation.ts";
import { sharesBy, UNATTRIBUTED } from "./concentration.ts";
import type { portfolioRisk } from "./risk.ts";
import type { ExposureSettings } from "./settings.ts";
import { keyOf, type ExposurePosition } from "./types.ts";

export interface ExposureAlert {
  id: string;
  severity: "warn" | "critical";
  title: string;
  detail: string;
  /** The positions involved. */
  contracts: string[];
}

/**
 * @param positions the open positions
 * @param limits each limit's use
 * @param risk the portfolio's risk with correlation
 * @param s the settings in force
 */
export function exposureAlertsOf(
  positions: readonly ExposurePosition[],
  limits: readonly LimitUse[],
  risk: ReturnType<typeof portfolioRisk>,
  s: ExposureSettings,
): ExposureAlert[] {
  const out: ExposureAlert[] = limits
    .filter((l) => l.status !== "ok")
    .map((l) => ({
      id: l.status === "breached" ? "exposure-limit-breached" : "exposure-limit-warning",
      severity: l.status === "breached" ? ("critical" as const) : ("warn" as const),
      title: `${l.limit} (${l.scope}) is ${l.status === "breached" ? "breached" : "past its warning level"}`,
      detail: `${String(l.usedUsd)} of ${String(l.limitUsd)} dollars used (${String(Math.round(l.usedShare * 1000) / 10)}%). Nothing is ordered or rebalanced.`,
      contracts: l.contracts,
    }));
  for (const key of ["factor", "signal", "team", "venue"] as const) {
    const limit = s.concentration[key];
    if (limit === null) continue;
    for (const x of sharesBy(positions, key)) {
      if (x.share <= limit || x.name === UNATTRIBUTED || x.name === "none") continue;
      out.push({
        id: `exposure-concentration-${key}`,
        severity: "warn",
        title: `${String(Math.round(x.share * 1000) / 10)}% of capital in positions rests on one ${key}: ${x.name}`,
        detail: `The threshold is ${String(limit * 100)}%. ${String(x.capital)} dollars depend on it.`,
        contracts: positions
          .filter((p) =>
            key === "factor"
              ? (p.factors ?? []).some((f) => f.factor === x.name)
              : keyOf(p, key) === x.name,
          )
          .map((p) => p.contractId),
      });
    }
  }
  if (risk.weeklyBudget && !risk.weeklyBudget.within)
    out.push({
      id: "exposure-weekly-budget",
      severity: "critical",
      title: "Correlated bad-week loss is over the weekly risk budget",
      detail: `Bad-week loss ${String(risk.weeklyBudget.badWeekLoss)} against a budget of ${String(risk.weeklyBudget.budgetUsd)} dollars (correlation model ${String(risk.correlationModel)}). The games adding most: ${risk.correlated.contributions
        .slice(0, 3)
        .map((c) => `${c.gameId} (${String(c.inBadWeeks)})`)
        .join(", ")}.`,
      contracts: positions
        .filter((p) => risk.correlated.contributions.slice(0, 3).some((c) => c.gameId === p.gameId))
        .map((p) => p.contractId),
    });
  return out;
}
