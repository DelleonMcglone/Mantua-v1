import { sql } from "drizzle-orm";
import { pgTable, uuid, varchar, timestamp, jsonb, text, index } from "drizzle-orm/pg-core";
import { users } from "./users.ts";

/**
 * Task 070 / AE-010 — the support tickets a conversation can open: the
 * summary the support agent wrote, the user (nullable for anonymous
 * chats), and the status a human moves.
 */
export const supportTickets = pgTable(
  "support_tickets",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** open | in_progress | resolved — moved by a human, never by the agent. */
    status: varchar("status", { length: 16 }).notNull().default("open"),
    /** billing | trading | agent | account | other */
    category: varchar("category", { length: 16 }).notNull(),
    summary: text("summary").notNull(),
    /** The last turns of the conversation, bounded, for the human. */
    transcript: jsonb("transcript")
      .notNull()
      .default(sql`'[]'::jsonb`),
    channel: varchar("channel", { length: 16 }).notNull().default("web"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("support_tickets_status_time_idx").on(t.status, t.createdAt)],
);

export type SupportTicket = typeof supportTickets.$inferSelect;
export type NewSupportTicket = typeof supportTickets.$inferInsert;
