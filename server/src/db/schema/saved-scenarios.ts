import { integer, jsonb, pgTable, serial, timestamp, unique, varchar } from "drizzle-orm/pg-core";

/**
 * Task 019 — the owner's named "what if" scenarios. Definitions only: a
 * name, a version and the overrides. Append-only, so re-running a saved
 * scenario each week uses a known version. Scenario results are
 * hypothetical and are never stored anywhere. Operator-only.
 */
export const savedScenarios = pgTable(
  "saved_scenarios",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 64 }).notNull(),
    version: integer("version").notNull(),
    overrides: jsonb("overrides").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("saved_scenarios_key").on(t.name, t.version)],
);
