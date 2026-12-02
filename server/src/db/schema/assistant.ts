import { index, jsonb, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Task 032 — the analytics assistant's conversations and turns (migration
 * 0056), insert-only: each turn keeps its answer, the tool calls and
 * result ids it rests on, its checks, the session focus, and the pinned
 * model and prompt version.
 */
const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const recordedAt = () => timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow();

export const assistantConversations = pgTable("assistant_conversations", {
  id: varchar("id", { length: 40 }).primaryKey(),
  createdAt: at("created_at").notNull(),
  model: varchar("model", { length: 64 }).notNull(),
  promptVersion: varchar("prompt_version", { length: 40 }).notNull(),
  recordedAt: recordedAt(),
});

export const assistantTurns = pgTable(
  "assistant_turns",
  {
    id: serial("id").primaryKey(),
    conversationId: varchar("conversation_id", { length: 40 }).notNull(),
    at: at("at").notNull(),
    message: text("message").notNull(),
    answer: text("answer").notNull(),
    mode: varchar("mode", { length: 12 }).notNull(),
    sources: jsonb("sources").notNull(),
    checks: jsonb("checks").notNull(),
    focus: jsonb("focus").notNull(),
    model: varchar("model", { length: 64 }).notNull(),
    promptVersion: varchar("prompt_version", { length: 40 }).notNull(),
    recordedAt: recordedAt(),
  },
  (t) => [index("assistant_turns_conversation").on(t.conversationId, t.id)],
);
