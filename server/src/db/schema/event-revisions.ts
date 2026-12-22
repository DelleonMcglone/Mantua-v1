import { sql } from "drizzle-orm";
import { bigserial, index, integer, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { events } from "./markets.ts";

/**
 * Track D1 (migration 0081) — append-only status and score revisions of a
 * game. See `lib/sports/event-revisions.ts`.
 */
export const eventRevisions = pgTable(
  "event_revisions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "restrict" }),
    availableAt: timestamp("available_at", { withTimezone: true }).default(sql`clock_timestamp()`),
    provider: varchar("provider", { length: 32 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    sourceTime: timestamp("source_time", { withTimezone: true }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("event_revisions_event_at").on(t.eventId, t.observedAt)],
);
export type EventRevision = typeof eventRevisions.$inferSelect;
