/**
 * Dead-man's switch for scheduled safety jobs (review F-8 follow-up).
 *
 * The halt watchdog pauses finished pools. Its failures already page
 * (`halt_watchdog_blocked`, `halt_watchdog_failed`, and its route answers
 * 500), but a watchdog that simply stops being called raises nothing. Each
 * run records a heartbeat here; `lib/alerts.ts` pages when no run has
 * succeeded for `HALT_WATCHDOG_STALE_MS`.
 */
import { eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { opsHeartbeats } from "../../db/schema/ops-heartbeats.ts";

export const HALT_WATCHDOG_HEARTBEAT = "halt-watchdog";

/**
 * The independent database backup (D-191 addendum item 7). The db-backup
 * workflow posts here after it has stored a backup and read its size
 * back; `lib/alerts.ts` pages when none has for `DB_BACKUP_STALE_MS`.
 */
export const DB_BACKUP_HEARTBEAT = "db-backup";

export { HALT_WATCHDOG_STALE_MS } from "../alerts.ts";

export async function recordHeartbeat(
  db: DB,
  name: string,
  ok: boolean,
  detail: unknown,
  now: Date = new Date(),
): Promise<void> {
  const row = { name, lastRunAt: now, detail: detail ?? null };
  await db
    .insert(opsHeartbeats)
    .values({ ...row, lastOkAt: ok ? now : null })
    .onConflictDoUpdate({
      target: opsHeartbeats.name,
      set: ok ? { ...row, lastOkAt: now } : row,
    });
}

export async function readHeartbeat(
  db: DB,
  name: string,
): Promise<{ lastRunAt: Date; lastOkAt: Date | null } | null> {
  const rows = await db
    .select({ lastRunAt: opsHeartbeats.lastRunAt, lastOkAt: opsHeartbeats.lastOkAt })
    .from(opsHeartbeats)
    .where(eq(opsHeartbeats.name, name))
    .limit(1);
  return rows[0] ?? null;
}
