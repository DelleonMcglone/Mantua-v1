import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 012 (D-164) — the feed's own health, for staleness at `as_of` and
 * the daily coverage report. A heartbeat is written once a minute while
 * the feed runs (connected or not, how many books are fresh, which are
 * stale); an incident is every connect, disconnect, resync, stale book,
 * malformed frame and REST failure. Small by design: one row a minute.
 */
export const venueFeedHeartbeats = pgTable(
  "venue_feed_heartbeats",
  {
    id: serial("id").primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
    connected: boolean("connected").notNull(),
    contracts: integer("contracts").notNull(),
    fresh: integer("fresh").notNull(),
    /** Contract ids whose book was stale at `at`. */
    staleContractIds: jsonb("stale_contract_ids").notNull(),
  },
  (t) => [index("venue_feed_heartbeats_at").on(t.venue, t.at)],
);

export const venueFeedIncidents = pgTable(
  "venue_feed_incidents",
  {
    id: serial("id").primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
    /** connected | disconnected | resync | stale | malformed | rest_error */
    kind: varchar("kind", { length: 16 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }),
    detail: text("detail"),
  },
  (t) => [index("venue_feed_incidents_at").on(t.venue, t.at)],
);
