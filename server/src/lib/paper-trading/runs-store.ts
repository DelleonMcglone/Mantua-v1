/**
 * Task 027 — the paper engine's run log (migration 0052): each run's
 * mode, the window it covered and what it did. Where the last run of a
 * mode ended is where the next one starts, so no stored data is skipped
 * between runs. Insert-only.
 */

import { desc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { simRuns } from "../../db/schema/paper-trading.ts";
import type { Mode } from "./types.ts";

/** Record one engine run: the window it covered and what it did. */
export async function recordRun(db: DB, mode: Mode, from: number, to: number, summary: unknown) {
  await db.insert(simRuns).values({ mode, fromAt: new Date(from), toAt: new Date(to), summary });
}

/** @returns where the last run of a mode ended, or null before the first */
export async function lastRunEnd(db: DB, mode: Mode): Promise<number | null> {
  const r = await db
    .select({ to: simRuns.toAt })
    .from(simRuns)
    .where(eq(simRuns.mode, mode))
    .orderBy(desc(simRuns.toAt))
    .limit(1);
  return r.at(0)?.to.getTime() ?? null;
}
