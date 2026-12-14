import { bigserial, index, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * A schedule change the sync noticed on a schedule league's game: its
 * start moved, it was postponed or cancelled, or a postponed game is back
 * on (lib/schedule/changes.ts). Append-only; written only by the schedule
 * sync. The game's current state is in `events`; this is the history.
 *
 * Migration 0064.
 */
export const scheduleChanges = pgTable(
  "schedule_changes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    leagueSlug: varchar("league_slug", { length: 32 }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 128 }).notNull(),
    /** rescheduled | postponed | cancelled | resumed */
    kind: varchar("kind", { length: 16 }).notNull(),
    oldStartsAt: timestamp("old_starts_at", { withTimezone: true }).notNull(),
    newStartsAt: timestamp("new_starts_at", { withTimezone: true }).notNull(),
    oldStatus: varchar("old_status", { length: 24 }).notNull(),
    newStatus: varchar("new_status", { length: 24 }).notNull(),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("schedule_changes_league_detected_idx").on(t.leagueSlug, t.detectedAt),
    index("schedule_changes_event_idx").on(t.providerEventId),
  ],
);

export type ScheduleChangeRow = typeof scheduleChanges.$inferSelect;
