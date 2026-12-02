import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Task 013 — contract specifications and settlement checks. Operator-only.
 *
 * `contract_spec_versions` is append-only: a new row each time a contract's
 * spec changes, valid from the retrieval time it was first seen, so
 * `get_spec(contract, as_of)` never applies new rules to past data. A row
 * whose raw rules text changed is `changed_review` until the owner
 * acknowledges it. `contract_settlements` is one row per settled contract,
 * checked against the spec in force at settlement.
 */
export const contractSpecVersions = pgTable(
  "contract_spec_versions",
  {
    id: serial("id").primaryKey(),
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    version: integer("version").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true, precision: 3 }).notNull(),
    rawHash: varchar("raw_hash", { length: 64 }).notNull(),
    spec: jsonb("spec").notNull(),
    complete: boolean("complete").notNull(),
    missing: jsonb("missing").notNull(),
    diff: jsonb("diff"),
    /** initial | changed_review | acknowledged */
    reviewStatus: varchar("review_status", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("contract_spec_versions_key").on(t.venue, t.contractId, t.version),
    index("contract_spec_versions_at").on(t.venue, t.contractId, t.validFrom),
    index("contract_spec_versions_review").on(t.reviewStatus),
  ],
);

export const contractSettlements = pgTable(
  "contract_settlements",
  {
    venue: varchar("venue", { length: 32 }).notNull(),
    contractId: varchar("contract_id", { length: 128 }).notNull(),
    canonicalGameId: varchar("canonical_game_id", { length: 32 }),
    settledAt: timestamp("settled_at", { withTimezone: true, precision: 3 }).notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true, precision: 3 }).notNull(),
    actualPayout: numeric("actual_payout", { precision: 6, scale: 4 }).notNull(),
    /** A number, "void", or null when no prediction could be made. */
    predictedPayout: varchar("predicted_payout", { length: 16 }),
    predictedReason: text("predicted_reason").notNull(),
    delayHours: numeric("delay_hours", { precision: 10, scale: 2 }).notNull(),
    judgedForTime: boolean("judged_for_time").notNull(),
    flags: jsonb("flags").notNull(),
    statuses: jsonb("statuses").notNull(),
    specVersion: integer("spec_version"),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.venue, t.contractId] }),
    index("contract_settlements_at").on(t.venue, t.settledAt),
  ],
);
