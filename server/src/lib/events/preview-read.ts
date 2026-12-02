/**
 * Task 031 — the events that invalidated a Task 028 preview, as reasons
 * the preview's validity check lists. Read-only.
 */

import { and, eq, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { previewEventInvalidations } from "../../db/schema/event-alerts.ts";

/**
 * @param db the Drizzle client
 * @param previewId the preview
 * @param now unix ms
 * @returns one reason per event recorded against it at or before now
 */
export async function invalidationsOf(db: DB, previewId: string, now: number): Promise<string[]> {
  const t = previewEventInvalidations;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.previewId, previewId), lte(t.at, new Date(now))))
    .orderBy(t.id);
  return rows.map((r) => `${r.reason} (event ${r.eventId})`);
}
