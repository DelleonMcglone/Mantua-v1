/**
 * Task 013 — the alert input from Postgres: spec versions whose rules text
 * changed and await review, and flagged settlements not yet acknowledged.
 */

import type { DB } from "../../db/client.ts";
import type { SpecAlertInput } from "./alerts.ts";
import { openSettlementFlags } from "./settlement-store.ts";
import { specsAwaitingReview } from "./store.ts";

/** @param db the Drizzle client */
export async function readSpecAlertInput(db: DB): Promise<SpecAlertInput> {
  const [review, flags] = await Promise.all([specsAwaitingReview(db), openSettlementFlags(db)]);
  return {
    changedForReview: review.map((r) => ({ contractId: r.contractId, version: r.version })),
    settlementFlags: flags.map((f) => ({
      contractId: f.contractId,
      gameId: f.gameId,
      flags: f.flags,
    })),
  };
}
