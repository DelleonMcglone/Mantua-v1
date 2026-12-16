import { pgTable, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Track A2 (migration 0079) — named job leases. A job runs only while it
 * holds its row; an expired row can be taken over, so a crashed run frees
 * the job after its time to live. See `lib/job-lease.ts`.
 */
export const jobLeases = pgTable("job_leases", {
  name: varchar("name", { length: 64 }).primaryKey(),
  holder: varchar("holder", { length: 64 }).notNull(),
  acquiredAt: timestamp("acquired_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
