/**
 * Homepage and agent UX spec, P2 (migration 0074): anonymous usage counts
 * for the Ask Mantua assistant and the home page's two cards. A row is an
 * event name from a fixed list, phone or desktop, and for a few events the
 * time since the page loaded. Nothing identifies a person or links two
 * rows: no user, wallet, IP, user agent, session id or conversation text.
 */
import { bigserial, index, integer, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

export const usageEvents = pgTable(
  "usage_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    name: varchar("name", { length: 40 }).notNull(),
    surface: varchar("surface", { length: 8 }).notNull(),
    elapsedMs: integer("elapsed_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("usage_events_created_idx").on(t.createdAt)],
);

export type UsageEventRow = typeof usageEvents.$inferSelect;
