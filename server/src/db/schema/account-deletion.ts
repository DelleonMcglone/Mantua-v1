/**
 * Migration 0095 — requests to delete an account (D-191 item 6). Written by
 * `lib/account-deletion`. The person's login id and wallet addresses are
 * here only while the deletion runs.
 */
import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { users } from "./users.ts";

const at = (name: string) => timestamp(name, { withTimezone: true });

export const accountDeletionRequests = pgTable(
  "account_deletion_requests",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    /** scheduled | running | done | cancelled. Running cannot be cancelled. */
    status: varchar("status", { length: 12 }).notNull().default("scheduled"),
    requestedAt: at("requested_at").notNull().defaultNow(),
    executeAfter: at("execute_after").notNull(),
    /** What stopped the last attempt to start: blocker codes, empty when nothing did. */
    blockers: jsonb("blockers")
      .notNull()
      .default(sql`'[]'::jsonb`),
    checkedAt: at("checked_at"),
    privyUserId: varchar("privy_user_id", { length: 128 }),
    wallets: jsonb("wallets"),
    loginDeletedAt: at("login_deleted_at"),
    finishedAt: at("finished_at"),
    /** Rows deleted or stripped, per table. */
    counts: jsonb("counts"),
    attempts: integer("attempts").notNull().default(0),
    lastError: varchar("last_error", { length: 200 }),
  },
  (t) => [index("account_deletion_due").on(t.status, t.executeAfter)],
);
