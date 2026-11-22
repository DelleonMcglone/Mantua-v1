/**
 * Task 022 — the operator alerts of reconciliation, from each account's
 * latest run: a warning when it found differences, with each one's likely
 * cause, and a notice when the venue could not be reached. Read-only.
 */

import { desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { reconciliationIssues, reconciliationRuns } from "../../db/schema/portfolio-ledger.ts";
import type { Alert } from "../alerts.ts";

/** Alerts from each account's latest run: open issues, or a venue that could not be reached. */
export async function reconciliationAlerts(db: DB): Promise<Alert[]> {
  const runs = await db.select().from(reconciliationRuns).orderBy(desc(reconciliationRuns.id));
  const latest = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!latest.has(r.accountId)) latest.set(r.accountId, r);
  const out: Alert[] = [];
  for (const r of latest.values()) {
    if (r.status === "issues") {
      const issues = await db
        .select()
        .from(reconciliationIssues)
        .where(eq(reconciliationIssues.runId, r.id));
      out.push({
        id: "portfolio-reconciliation",
        severity: "warn",
        title: `Reconciliation found ${String(r.issues)} difference(s) on ${r.accountId}`,
        detail: issues
          .slice(0, 5)
          .map(
            (i) =>
              `${i.kind}${i.contractId ? ` ${i.contractId.slice(0, 12)}…` : ""}: ${i.likelyCause}`,
          )
          .join("; "),
        runbook: "docs/tasks/022-portfolio-positions.md",
      });
    } else if (r.status === "venue unavailable")
      out.push({
        id: "portfolio-reconciliation-unavailable",
        severity: "info",
        title: `Reconciliation could not reach the venue for ${r.accountId}`,
        detail: "The last run compared nothing. It runs again on the next schedule.",
        runbook: "docs/tasks/022-portfolio-positions.md",
      });
  }
  return out;
}
