import { sql } from "drizzle-orm";
import { pgTable, uuid, varchar, timestamp, boolean, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./users.ts";

/**
 * Task 070 (Phase 13) / D-151 — the agent's public identity: one row per
 * user with the handle the performance page (`/agents/<handle>`) is
 * served under, the wallet the ledger is derived for, and whether the
 * page is reachable. The posting columns and the post record were
 * removed with the social agent (D-151, 2026-11-13); the table keeps its
 * original name so no data moved.
 */
export const agentProfiles = pgTable(
  "agent_social_profiles",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Lower-case, 3–24 chars of [a-z0-9_]; the public URL segment. */
    handle: varchar("handle", { length: 24 }).notNull(),
    displayName: varchar("display_name", { length: 48 }).notNull(),
    bio: varchar("bio", { length: 280 }).notNull().default(""),
    /** The agent wallet the ledger is derived for (lower-case). */
    walletAddress: varchar("wallet_address", { length: 42 }).notNull(),
    /** Public page reachable; false hides it (404) without deleting anything. */
    isPublic: boolean("is_public").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("agent_social_profiles_user_uq").on(t.userId),
    uniqueIndex("agent_social_profiles_handle_uq").on(t.handle),
  ],
);

export type AgentProfile = typeof agentProfiles.$inferSelect;
export type NewAgentProfile = typeof agentProfiles.$inferInsert;
