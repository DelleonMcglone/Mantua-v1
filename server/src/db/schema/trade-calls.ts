import { index, integer, jsonb, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Task 020 — the record of every trade quality call. Insert-only: a
 * database trigger refuses any UPDATE or DELETE, so a recorded call is
 * never edited afterwards, and a check refuses a call dated at or after
 * kickoff (both in migration 0046). `kind` is `call` (a first or changed call),
 * `reassessment` (a wait re-assessed at its trigger) or `expiry` (a wait
 * whose kickoff came first); the last two link to the row before through
 * `previous_id`. `facts` is the input the call was made from. Operator-only.
 */
export const tradeCalls = pgTable(
  "trade_calls",
  {
    id: serial("id").primaryKey(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    side: varchar("side", { length: 3 }).notNull(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    asOf: timestamp("as_of", { withTimezone: true, precision: 3 }).notNull(),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true, precision: 3 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    call: varchar("call", { length: 16 }).notNull(),
    rulesVersion: integer("rules_version").notNull(),
    triggerAt: timestamp("trigger_at", { withTimezone: true, precision: 3 }),
    previousId: integer("previous_id"),
    facts: jsonb("facts").notNull(),
    assessment: jsonb("assessment").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trade_calls_contract").on(t.contractId, t.side, t.id)],
);
