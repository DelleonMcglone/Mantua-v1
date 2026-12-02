/**
 * Task 030 — recording a run's conflicts, summaries and rule actions,
 * insert-only.
 */

import type { DB } from "../../db/client.ts";
import { researchActions, researchConflicts, researchSummaries } from "../../db/schema/research.ts";
import type { Conflict } from "./conflicts.ts";
import type { Action } from "./rules.ts";
import type { Summary } from "./summary.ts";

/** Conflicts, the summary and the rule actions of one run. */
export async function saveOutcome(
  db: DB,
  runId: string,
  conflicts: readonly Conflict[],
  summaries: readonly { kind: "game" | "slate"; gameIds: string[]; summary: Summary }[],
  actions: readonly Action[],
): Promise<void> {
  if (conflicts.length > 0)
    await db.insert(researchConflicts).values(
      conflicts.map((c) => ({
        runId,
        keyA: c.keys[0],
        versionA: c.versions[0],
        keyB: c.keys[1],
        versionB: c.versions[1],
        playerId: c.playerId,
        gameId: c.gameId,
        status: c.status,
        preferred: c.preferred,
        why: c.why,
      })),
    );
  if (summaries.length > 0)
    await db.insert(researchSummaries).values(
      summaries.map((s) => ({
        runId,
        kind: s.kind,
        gameIds: s.gameIds,
        writer: s.summary.writer,
        model: s.summary.model,
        promptVersion: s.summary.promptVersion,
        sentences: s.summary.sentences,
        rejected: s.summary.rejected,
      })),
    );
  if (actions.length > 0)
    await db.insert(researchActions).values(
      actions.map((a) => ({
        runId,
        rule: a.rule,
        kind: a.kind,
        findingKey: a.findingKey,
        gameId: a.gameId,
        contractId: "contractId" in a ? a.contractId : null,
        side: "side" in a ? a.side : null,
        detail: a,
      })),
    );
}
