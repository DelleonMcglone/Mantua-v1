import { jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Migration 0089 — the last run of a scheduled safety job, so a job that
 * stops running is itself an alert (a dead-man's switch). Today one row:
 * `halt-watchdog` (review F-8), written by its cron route and by
 * live-sync. `lastOkAt` moves only on a run that raised no alert.
 */
export const opsHeartbeats = pgTable("ops_heartbeats", {
  name: varchar("name", { length: 64 }).primaryKey(),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull(),
  lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
  detail: jsonb("detail"),
});
