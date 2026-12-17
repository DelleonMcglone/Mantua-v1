import {
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Review F-11 (migration 0088) — owner approvals for settlement overrides.
 *
 * An override is proposed with the ops key, approved by the owner's own
 * signature over the exact row (market, action, outcome, evidence hash,
 * nonce, validity window), and executed once. The server keeps only the
 * owner's public address. Rows are never deleted, and a used or cancelled
 * row never changes again (database triggers).
 */
export const overrideAuthorizations = pgTable(
  "override_authorizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chainId: integer("chain_id").notNull(),
    marketId: varchar("market_id", { length: 66 }).notNull(),
    action: varchar("action", { length: 8 }).notNull(),
    /** Market vocabulary: 0 = YES won, 1 = NO won; null for a void. */
    outcome: smallint("outcome"),
    /** What the owner checked (links, quotes); bound by its hash. */
    evidence: text("evidence").notNull(),
    evidenceHash: varchar("evidence_hash", { length: 66 }).notNull(),
    note: text("note").notNull(),
    nonce: varchar("nonce", { length: 66 }).notNull(),
    /** The exact text the owner signs. */
    message: text("message").notNull(),
    proposedAt: timestamp("proposed_at", { withTimezone: true }).notNull(),
    notBefore: timestamp("not_before", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("override_authorizations_nonce_uq").on(t.nonce)],
);
