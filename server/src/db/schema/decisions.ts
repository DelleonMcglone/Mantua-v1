import {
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
 * Task 033 — decisions, their step timeline and the watchlist (migration
 * 0057), insert-only. A decision's state is derived from its steps.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const recordedAt = () => timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow();

export const decisions = pgTable(
  "decisions",
  {
    id: varchar("id", { length: 40 }).primaryKey(),
    createdAt: at("created_at").notNull(),
    gameId: varchar("game_id", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }),
    side: varchar("side", { length: 4 }),
    origin: varchar("origin", { length: 16 }).notNull(),
    conversationId: varchar("conversation_id", { length: 40 }),
    recordedAt: recordedAt(),
  },
  (t) => [index("decisions_game").on(t.gameId, t.createdAt)],
);

export const decisionSteps = pgTable(
  "decision_steps",
  {
    id: serial("id").primaryKey(),
    decisionId: varchar("decision_id", { length: 40 }).notNull(),
    at: at("at").notNull(),
    kind: varchar("kind", { length: 20 }).notNull(),
    actor: varchar("actor", { length: 8 }).notNull(),
    source: varchar("source", { length: 40 }).notNull(),
    ref: jsonb("ref").notNull(),
    summary: text("summary").notNull(),
    durationMs: integer("duration_ms"),
    recordedAt: recordedAt(),
  },
  (t) => [index("decision_steps_decision").on(t.decisionId, t.id)],
);

export const watchlistEntries = pgTable("watchlist_entries", {
  id: serial("id").primaryKey(),
  at: at("at").notNull(),
  action: varchar("action", { length: 8 }).notNull(),
  gameId: varchar("game_id", { length: 32 }).notNull(),
  contractId: varchar("contract_id", { length: 128 }),
  recordedAt: recordedAt(),
});
