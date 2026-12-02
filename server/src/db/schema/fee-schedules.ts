import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 016 — fee schedule versions detected by the monitor. Append-only: a
 * row each time a venue's published fee parameters differ from the version
 * in force, valid from the time it was first seen, so `estimate_costs`
 * never applies new fees to an earlier as_of. `detected` until the owner
 * acknowledges it. The reviewed versions are data files in
 * `docs/venues/fee-schedules/`. Operator-only.
 */
export const feeScheduleVersions = pgTable(
  "fee_schedule_versions",
  {
    id: serial("id").primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    version: integer("version").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true, precision: 3 }).notNull(),
    retrievedAt: timestamp("retrieved_at", { withTimezone: true, precision: 3 }).notNull(),
    /** The full version, in the data file's shape. */
    schedule: jsonb("schedule").notNull(),
    diff: jsonb("diff").notNull(),
    /** detected | acknowledged */
    reviewStatus: varchar("review_status", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("fee_schedule_versions_key").on(t.venue, t.version),
    index("fee_schedule_versions_review").on(t.reviewStatus),
  ],
);
