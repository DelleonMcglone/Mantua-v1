import { index, integer, jsonb, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";

/** Task 026 — each recorded `risk_status` (migration 0051), for alerts on what changed. Insert-only. */
export const riskStatusSnapshots = pgTable(
  "risk_status_snapshots",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
    accountType: varchar("account_type", { length: 8 }).notNull(),
    policyVersion: integer("policy_version").notNull(),
    status: jsonb("status").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("risk_status_snapshots_type").on(t.accountType, t.id)],
);
