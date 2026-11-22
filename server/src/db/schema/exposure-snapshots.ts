import { index, jsonb, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Task 024 — exposure snapshots (migration 0050): the daily report and
 * the pre-kickoff snapshot of each NFL week, with the alerts raised.
 * Insert-only.
 */
export const exposureSnapshots = pgTable(
  "exposure_snapshots",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
    accountType: varchar("account_type", { length: 8 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    week: varchar("week", { length: 32 }),
    correlationModel: varchar("correlation_model", { length: 16 }).notNull(),
    summary: jsonb("summary").notNull(),
    alerts: jsonb("alerts").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("exposure_snapshots_type").on(t.accountType, t.id)],
);
