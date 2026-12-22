import {
  bigserial,
  index,
  integer,
  pgTable,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Audit A-3 (migration 0084) — append-only sportsbook line history of a
 * schedule game, per book. `kind` "open" is the book's opening line, kept
 * once; "current" gets a row each time the book's latest line changes
 * from its last stored row. `events.line_*` keeps the last line read;
 * this keeps how it got there. See `lib/schedule/line-history.ts`.
 */
export const eventLineHistory = pgTable(
  "event_line_history",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    availableAt: timestamp("available_at", { withTimezone: true }).default(sql`clock_timestamp()`),
    provider: varchar("provider", { length: 32 }).notNull(),
    providerEventId: varchar("provider_event_id", { length: 64 }).notNull(),
    leagueSlug: varchar("league_slug", { length: 16 }).notNull(),
    book: varchar("book", { length: 32 }).notNull(),
    /** "open" | "current". */
    kind: varchar("kind", { length: 8 }).notNull(),
    contentHash: varchar("content_hash", { length: 64 }),
    homeBps: integer("home_bps").notNull(),
    drawBps: integer("draw_bps"),
    awayBps: integer("away_bps").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("event_line_history_game").on(t.provider, t.providerEventId, t.book, t.readAt),
    index("event_line_history_league").on(t.leagueSlug, t.startsAt),
    uniqueIndex("event_line_history_league_open_uq")
      .on(t.provider, t.leagueSlug, t.providerEventId, t.book)
      .where(sql`kind = 'open'`),
  ],
);
export type EventLineHistoryRow = typeof eventLineHistory.$inferSelect;
