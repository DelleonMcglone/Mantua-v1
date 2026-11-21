/**
 * Task 010 — the synthesis's run records for one recorder run: per decision
 * time, the due games, the synthesis rows written, and the games without
 * a market (counted as missing, never synthesized from models alone).
 */

import type { LiveDecision, LiveForecastRow } from "../lib/calibration/live.ts";
import type { Isolated } from "../lib/lifecycle/isolate.ts";
import type { RunRecord } from "./live-families.ts";

export function synthesisRuns(
  due: readonly { decision: LiveDecision }[],
  syn: { rows: readonly LiveForecastRow[] },
  run: Pick<Isolated<unknown>, "status" | "latencyMs" | "error">,
): RunRecord[] {
  return [...new Set(due.map((d) => d.decision))].map((decision) => ({
    model: "synthesis",
    modelVersion: syn.rows.find((r) => r.decision === decision)?.modelVersion ?? null,
    decision,
    status: run.status,
    latencyMs: run.latencyMs,
    due: due.filter((d) => d.decision === decision).length,
    forecasts: syn.rows.filter((r) => r.decision === decision).length,
    invalid: 0,
    error: run.error,
  }));
}
