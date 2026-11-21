/**
 * Task 010 — a model's operational health at one decision time, from the
 * shadow run log: runs, failures (failed or timed out), the current run of
 * consecutive failures, slow runs (over 10 minutes), input errors (due
 * games a successful run still could not forecast, e.g. no consensus for
 * the synthesis), invalid outputs, the last 7 days' coverage, latency.
 * Pure.
 */

export interface RunLogRow {
  model: string;
  decision: string;
  status: string;
  latencyMs: number;
  due: number;
  forecasts: number;
  invalid: number;
  createdAt: Date;
}

export interface Ops {
  runs: number;
  failed: number;
  failureRate: number | null;
  consecutiveFailures: number;
  slowRuns: number;
  inputErrors: number;
  invalid: number;
  weeklyCoverage: number | null;
  medianLatencyMs: number | null;
  maxLatencyMs: number | null;
}

export const SLOW_RUN_MS = 10 * 60_000;
const WEEK_MS = 7 * 24 * 3_600_000;

export function opsOf(
  log: readonly RunLogRow[],
  model: string,
  decision: string,
  nowMs: number,
): Ops {
  const rows = log
    .filter((r) => r.model === model && r.decision === decision)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const failed = rows.filter((r) => r.status !== "ok");
  let streak = 0;
  for (let k = rows.length - 1; k >= 0 && rows[k].status !== "ok"; k -= 1) streak += 1;
  const week = rows.filter((r) => nowMs - r.createdAt.getTime() <= WEEK_MS);
  const due = week.reduce((s, r) => s + r.due, 0);
  const lat = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  return {
    runs: rows.length,
    failed: failed.length,
    failureRate: rows.length ? failed.length / rows.length : null,
    consecutiveFailures: streak,
    slowRuns: rows.filter((r) => r.latencyMs > SLOW_RUN_MS).length,
    inputErrors: rows
      .filter((r) => r.status === "ok")
      .reduce((s, r) => s + Math.max(0, r.due - r.forecasts - r.invalid), 0),
    invalid: rows.reduce((s, r) => s + r.invalid, 0),
    weeklyCoverage: due ? week.reduce((s, r) => s + r.forecasts, 0) / due : null,
    medianLatencyMs: lat.length ? lat[Math.floor(lat.length / 2)] : null,
    maxLatencyMs: lat.length ? lat[lat.length - 1] : null,
  };
}
