/**
 * Task 026 — the alerts of the risk policy, from two snapshots of
 * `risk_status`: every limit past its warning level (warn) or breached
 * (critical), with the positions involved; a new drawdown level reached
 * or left; a response turning on or off. Nothing is ordered or closed.
 * Pure.
 */

import type { Alert } from "../alerts.ts";
import type { RiskStatus } from "./status.ts";

const RUNBOOK = "docs/tasks/026-drawdown-risk-reporting.md";
const pct = (x: number | null): string =>
  x === null ? "none" : `${String(Math.round(x * 1000) / 10)}%`;

/**
 * @param type paper or live
 * @param prev the snapshot before, or null for the first
 * @param now the latest snapshot
 */
export function riskAlertsOf(type: string, prev: RiskStatus | null, now: RiskStatus): Alert[] {
  const label = type.toUpperCase();
  const out: Alert[] = now.limits
    .filter((l) => l.status !== "ok")
    .map((l) => ({
      id: l.status === "breached" ? "risk-limit-breached" : "risk-limit-warning",
      severity: l.status === "breached" ? ("critical" as const) : ("warn" as const),
      title: `${label}: ${l.limit} (${l.scope}) is ${l.status === "breached" ? "breached" : "past its warning level"}`,
      detail: `${String(l.usedUsd)} of ${String(l.limitUsd)} (policy version ${String(now.policyVersion)}). Positions: ${l.contracts.map((c) => c.slice(0, 12)).join(", ") || "none"}. No exit or trade is forced.`,
      runbook: RUNBOOK,
    }));
  if (prev && prev.drawdown.level !== now.drawdown.level)
    out.push({
      id: "risk-drawdown-level",
      severity: (now.drawdown.level ?? 0) > (prev.drawdown.level ?? 0) ? "critical" : "info",
      title: `${label}: the drawdown moved from the ${pct(prev.drawdown.level)} level to ${pct(now.drawdown.level)}`,
      detail: `Drawdown now ${pct(now.drawdown.currentPct)}.`,
      runbook: RUNBOOK,
    });
  const key = (r: { response: string; because: string }) =>
    `${r.response}|${r.because.replace(/\d+(\.\d+)?%? passed/, "passed")}`;
  const was = new Set((prev?.responses ?? []).map(key));
  const is = new Set(now.responses.map(key));
  for (const r of now.responses)
    if (!was.has(key(r)))
      out.push({
        id: "risk-response-on",
        severity: "warn",
        title: `${label}: risk policy response on: ${r.response}`,
        detail: r.because,
        runbook: RUNBOOK,
      });
  for (const r of prev?.responses ?? [])
    if (!is.has(key(r)))
      out.push({
        id: "risk-response-off",
        severity: "info",
        title: `${label}: risk policy response off: ${r.response}`,
        detail: r.because,
        runbook: RUNBOOK,
      });
  return out;
}
