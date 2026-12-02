import { sql } from "drizzle-orm";
import { integer, pgTable, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

/**
 * Task 001 (D-152) — the odds feed's fetch ledger: one row per provider
 * call, keyed by what was requested, so a backfill re-run skips what it
 * already has and the credits the provider reports are accounted for.
 * `rejected` counts quotes in the response that did not parse; they are
 * counted here rather than dropped silently.
 */
export const oddsSnapshotFetches = pgTable(
  "odds_snapshot_fetches",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    provider: varchar("provider", { length: 32 }).notNull(),
    /** historical | live. */
    mode: varchar("mode", { length: 16 }).notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    snapshotAt: timestamp("snapshot_at", { withTimezone: true }).notNull(),
    events: integer("events").notNull(),
    rawRows: integer("raw_rows").notNull(),
    rejected: integer("rejected").notNull().default(0),
    creditsRemaining: integer("credits_remaining"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("odds_snapshot_fetches_key").on(t.provider, t.mode, t.requestedAt)],
);

export type NewOddsFetchRow = typeof oddsSnapshotFetches.$inferInsert;
