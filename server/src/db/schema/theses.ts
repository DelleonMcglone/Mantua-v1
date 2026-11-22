import { index, integer, jsonb, pgTable, serial, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Task 021 — every version of an investment thesis. Insert-only (a
 * database trigger refuses UPDATE and DELETE) and never dated at or after
 * kickoff (a check, both in migration 0047). A new version links to the
 * one before through `previous_id`; `changes` lists the key inputs that
 * moved. Operator-only.
 */
export const theses = pgTable(
  "theses",
  {
    id: serial("id").primaryKey(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    side: varchar("side", { length: 3 }).notNull(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    asOf: timestamp("as_of", { withTimezone: true, precision: 3 }).notNull(),
    kickoffAt: timestamp("kickoff_at", { withTimezone: true, precision: 3 }).notNull(),
    version: integer("version").notNull(),
    previousId: integer("previous_id"),
    call: varchar("call", { length: 16 }).notNull(),
    rulesVersion: integer("rules_version").notNull(),
    key: jsonb("key").notNull(),
    changes: jsonb("changes").notNull(),
    thesis: jsonb("thesis").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("theses_contract").on(t.contractId, t.side, t.id)],
);

/**
 * Task 021 — each state a thesis moved to: draft, active, invalidated,
 * settled, reviewed. Insert-only; the current state is the latest event.
 * The review is the detail of the `reviewed` event.
 */
export const thesisEvents = pgTable(
  "thesis_events",
  {
    id: serial("id").primaryKey(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    side: varchar("side", { length: 3 }).notNull(),
    thesisId: integer("thesis_id").notNull(),
    state: varchar("state", { length: 16 }).notNull(),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
    detail: jsonb("detail").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("thesis_events_contract").on(t.contractId, t.side, t.id)],
);
