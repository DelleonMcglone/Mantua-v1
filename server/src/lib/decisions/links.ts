/**
 * Task 033 — links back from what a decision produced to the decision: a
 * position (by its contract), a paper order or a preview (by its id).
 * Each is found from the decisions' own recorded steps.
 */

import { desc, eq, inArray, or, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { decisionSteps, decisions } from "../../db/schema/decisions.ts";

/**
 * @param db the Drizzle client
 * @param contractId a contract a decision is on, or chose on its game
 * @returns the ids of the decisions on that contract, newest first
 */
export async function decisionsOnContract(db: DB, contractId: string): Promise<string[]> {
  const viaSteps = db
    .select({ id: decisionSteps.decisionId })
    .from(decisionSteps)
    .where(sql`${decisionSteps.ref} -> 'input' ->> 'contractId' = ${contractId}`);
  const rows = await db
    .select({ id: decisions.id })
    .from(decisions)
    .where(or(eq(decisions.contractId, contractId), inArray(decisions.id, viaSteps)))
    .orderBy(desc(decisions.createdAt));
  return rows.map((r) => r.id);
}

/**
 * @param db the Drizzle client
 * @param previewId a Task 028 preview id
 * @returns the decision whose step made the preview, or null
 */
export async function decisionOfPreview(db: DB, previewId: string): Promise<string | null> {
  const r = await db
    .select({ id: decisionSteps.decisionId })
    .from(decisionSteps)
    .where(sql`${decisionSteps.ref} ->> 'previewId' = ${previewId}`)
    .limit(1);
  return r.at(0)?.id ?? null;
}
