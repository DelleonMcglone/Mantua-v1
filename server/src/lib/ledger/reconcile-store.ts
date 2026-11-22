/**
 * Task 022 — storing a reconciliation run and its issues. Both tables
 * are insert-only (a database trigger refuses updates and deletes): a
 * later run that finds no difference is how an issue is shown resolved.
 */

import type { DB } from "../../db/client.ts";
import { reconciliationIssues, reconciliationRuns } from "../../db/schema/portfolio-ledger.ts";
import type { Issue } from "./reconcile.ts";

/**
 * @param db the Drizzle client
 * @param accountId the account reconciled
 * @param now unix ms
 * @param status how the run ended
 * @param derived Mantua's numbers at the report's time
 * @param reported the venue's numbers, or null when none were read
 * @param issues the differences above tolerance
 * @returns the run's id
 */
export async function storeRun(
  db: DB,
  accountId: string,
  now: number,
  status: string,
  derived: object,
  reported: object | null,
  issues: readonly Issue[],
): Promise<number> {
  const run = await db
    .insert(reconciliationRuns)
    .values({ accountId, at: new Date(now), status, derived, reported, issues: issues.length })
    .returning({ id: reconciliationRuns.id });
  const runId = run.at(0)?.id ?? 0;
  for (const i of issues)
    await db.insert(reconciliationIssues).values({
      runId,
      accountId,
      kind: i.kind,
      contractId: i.contractId,
      derived: String(i.derived),
      reported: String(i.reported),
      difference: String(i.difference),
      likelyCause: i.likelyCause,
      eventIds: i.eventIds,
      at: new Date(now),
    });
  return runId;
}
