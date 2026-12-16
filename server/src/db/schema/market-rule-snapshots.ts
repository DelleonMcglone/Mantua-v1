import { integer, jsonb, pgTable, timestamp, varchar } from "drizzle-orm/pg-core";
import { markets } from "./markets.ts";

/**
 * Track A3 (migration 0080) — the settlement terms each market opened
 * under. Insert-only (a trigger refuses update and delete). See
 * `lib/settlement-rules/rulebook.ts`.
 */
export const marketRuleSnapshots = pgTable("market_rule_snapshots", {
  marketId: varchar("market_id", { length: 66 })
    .primaryKey()
    .references(() => markets.marketId, { onDelete: "restrict" }),
  ruleSetId: varchar("rule_set_id", { length: 48 }).notNull(),
  ruleVersion: integer("rule_version").notNull(),
  ruleHash: varchar("rule_hash", { length: 64 }).notNull(),
  terms: jsonb("terms").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});
