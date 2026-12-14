/**
 * The in-app notification inbox (owner, 2026-12-13): one row per thing that
 * actually happened to a user (a confirmed trade, an agent action, a
 * settlement, a position alert, a failure), with its read state. The bell
 * in the header and its toasts read from here.
 *
 * Rows are written by the notification dispatcher from recorded system
 * events, never from chat text. `(user_id, tag)` is the idempotency key: a
 * replayed fill report or a re-run cron tick stores one row.
 */
import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "./users.ts";

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The event's tag (lib/push/notifications.ts): unique per user. */
    tag: varchar("tag", { length: 160 }).notNull(),
    /** trades | positions | games | agent | settlement | system. */
    topic: varchar("topic", { length: 16 }).notNull(),
    /** live | paper: shown on the row so the two are never confused. */
    mode: varchar("mode", { length: 8 }).notNull().default("live"),
    /** info | success | warning | error: the row's and the toast's tone. */
    tone: varchar("tone", { length: 8 }).notNull().default("info"),
    title: varchar("title", { length: 160 }).notNull(),
    body: text("body").notNull(),
    /** In-app path opened on click (client/src/lib/launch-route.ts). */
    url: varchar("url", { length: 400 }).notNull(),
    /** Structured detail: `agentDetail` is the record behind "View agent reasoning". */
    data: jsonb("data")
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    unique("notifications_user_tag_uq").on(t.userId, t.tag),
    index("notifications_user_time_idx").on(t.userId, t.createdAt),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;

/**
 * Which categories a user keeps in the inbox (owner's spec, 2026-12-13).
 * One row per user; a category missing from `topics` is on. Browser push
 * keeps its own switches per browser (push_subscriptions.topics).
 */
export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  topics: jsonb("topics")
    .notNull()
    .default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
