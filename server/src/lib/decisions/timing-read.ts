/**
 * Task 033 — how long the flow's steps took, from the durations recorded
 * on each step: the 95th percentile per step kind against the step
 * target, and how many steps it rests on. Steps recorded without a
 * duration (an order placed on the preview screen) are left out.
 */

import { and, gte, isNotNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { decisionSteps } from "../../db/schema/decisions.ts";
import { TARGETS_MS, p95 } from "./timing.ts";

/**
 * @param db the Drizzle client
 * @param sinceMs the window's start, unix ms
 * @returns per step kind: the count, the 95th percentile and whether it is within the target
 */
export async function stepTimings(db: DB, sinceMs: number) {
  const rows = await db
    .select({ kind: decisionSteps.kind, ms: decisionSteps.durationMs })
    .from(decisionSteps)
    .where(and(gte(decisionSteps.at, new Date(sinceMs)), isNotNull(decisionSteps.durationMs)));
  const by = new Map<string, number[]>();
  for (const r of rows) if (r.ms !== null) by.set(r.kind, [...(by.get(r.kind) ?? []), r.ms]);
  return {
    targetMs: TARGETS_MS.step,
    kinds: [...by.entries()].map(([kind, ms]) => {
      const q = p95(ms);
      return { kind, steps: ms.length, p95Ms: q, withinTarget: q !== null && q <= TARGETS_MS.step };
    }),
  };
}
