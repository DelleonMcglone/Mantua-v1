/**
 * Task 010 — the shadow monitoring alerts with the documented thresholds
 * (docs/shadow-promotion-criteria.md): a failed run, repeated failures or
 * low weekly coverage (critical), a slow run, input errors, calibration
 * drift over the last 100 scored games, and a candidate significantly
 * worse than production (early warning). Pure.
 */

import type { Alert } from "../alerts.ts";

export interface MonitorInput {
  model: string;
  decision: string;
  failedRuns: number;
  consecutiveFailures: number;
  weeklyCoverage: number | null;
  slowRuns: number;
  inputErrors: number;
  /** Last 100 scored games: calibration slope and ECE. */
  recent: { n: number; slope: number | null; ece: number | null } | null;
  /** Candidate − production log loss, paired. */
  vsProduction: { n: number; mean: number; lo: number; hi: number } | null;
}

const RUNBOOK = "docs/runbook-shadow-mode.md";

export function monitorAlerts(i: MonitorInput): Alert[] {
  const out: Alert[] = [];
  const at = `${i.model} at ${i.decision}`;
  const add = (id: string, severity: Alert["severity"], title: string, detail: string) =>
    out.push({ id, severity, title, detail, runbook: `${RUNBOOK}#alerts` });
  if (i.failedRuns > 0)
    add(
      "run-failed",
      "warn",
      `Recorder run failed: ${at}`,
      `${String(i.failedRuns)} failed run(s) this week`,
    );
  if (i.consecutiveFailures >= 3 || (i.weeklyCoverage !== null && i.weeklyCoverage < 0.95))
    add(
      "repeated-failures",
      "critical",
      `Shadow recording failing: ${at}`,
      `${String(i.consecutiveFailures)} consecutive failures; weekly coverage ${i.weeklyCoverage === null ? "n/a" : `${(i.weeklyCoverage * 100).toFixed(1)}%`}`,
    );
  if (i.slowRuns > 0)
    add(
      "slow-run",
      "warn",
      `Slow recorder run: ${at}`,
      `${String(i.slowRuns)} run(s) over 10 minutes`,
    );
  if (i.inputErrors > 0)
    add(
      "input-errors",
      "warn",
      `Input errors: ${at}`,
      `${String(i.inputErrors)} missing input(s) or due games without a consensus`,
    );
  const r = i.recent;
  if (
    r &&
    r.n >= 100 &&
    ((r.slope !== null && (r.slope < 0.6 || r.slope > 1.5)) || (r.ece !== null && r.ece > 0.08))
  )
    add(
      "calibration-drift",
      "warn",
      `Calibration drift: ${at}`,
      `last ${String(r.n)} games: slope ${r.slope?.toFixed(2) ?? "n/a"}, ECE ${r.ece?.toFixed(3) ?? "n/a"}`,
    );
  const v = i.vsProduction;
  if (v && v.n >= 100 && v.mean > 0.02 && v.lo > 0)
    add(
      "worse-than-production",
      "warn",
      `Candidate significantly worse than production: ${at}`,
      `log loss +${v.mean.toFixed(3)} [${v.lo.toFixed(3)}, ${v.hi.toFixed(3)}] over ${String(v.n)} paired games`,
    );
  return out;
}
