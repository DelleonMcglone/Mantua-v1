/**
 * Task 020 — the alert for waits that resolved: a wait re-assessed to
 * Actionable or Pass at its trigger, or expired at kickoff. Read from the
 * record of calls; shown with the platform's other operator alerts.
 */

import { gte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { tradeCalls } from "../../db/schema/trade-calls.ts";
import type { Alert } from "../alerts.ts";

/**
 * Alerts for waits that resolved in the last day: re-assessed to
 * Actionable or Pass, or expired at kickoff.
 * @param db the Drizzle client
 * @param now unix ms
 */
export async function waitAlerts(db: DB, now: number): Promise<Alert[]> {
  const t = tradeCalls;
  const rows = await db
    .select()
    .from(t)
    .where(gte(t.recordedAt, new Date(now - 86_400_000)));
  const done = rows.filter(
    (r) =>
      (r.kind === "reassessment" && (r.call === "Actionable" || r.call === "Pass")) ||
      r.kind === "expiry",
  );
  if (done.length === 0) return [];
  const line = (r: (typeof done)[number]) =>
    `${r.contractId.slice(0, 12)}… ${r.kind === "expiry" ? "expired at kickoff" : `is now ${r.call}`}`;
  return [
    {
      id: "trade-wait-resolved",
      severity: "info",
      title: "A waiting trade call resolved",
      detail: done.slice(0, 5).map(line).join("; "),
      runbook: "docs/tasks/020-trade-quality.md",
    },
  ];
}
