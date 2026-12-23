/**
 * Migration 0090 — eligibility records (age gating and US geofencing spec,
 * phases 1 to 3). Three tables, all insert-only: a change is a new row, so
 * the history is the audit trail.
 *
 *   age_attestation_events   what a user declared about their age, and what
 *                            an authorized review later decided about it
 *   jurisdiction_policies    one row per approved change to a jurisdiction's
 *                            status; a jurisdiction with no row is UNREVIEWED
 *   eligibility_decisions    every recorded allow or deny, with its reason
 *
 * Nothing here holds a date of birth, a name, an identity document or a
 * coordinate. The logic that reads these rows is in `lib/eligibility/`.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./users.ts";

export const ageAttestationEvents = pgTable(
  "age_attestation_events",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "confirmed" | "declined" | "underage" | "invalidated" | "review_cleared". */
    kind: varchar("kind", { length: 16 }).notNull(),
    /** "user" for a declaration, "review" for an authorized review. */
    source: varchar("source", { length: 8 }).notNull(),
    /** The age the user confirmed being at least; null unless confirmed. */
    ageThreshold: smallint("age_threshold"),
    /** The wording version of the declaration shown. */
    attestationVersion: varchar("attestation_version", { length: 16 }),
    termsVersion: varchar("terms_version", { length: 16 }),
    privacyVersion: varchar("privacy_version", { length: 16 }),
    /** Review rows only: who decided, and why. */
    reviewer: varchar("reviewer", { length: 128 }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("age_attestation_events_user_idx").on(t.userId, t.createdAt)],
);

export const jurisdictionPolicies = pgTable(
  "jurisdiction_policies",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    /** Rises by one with every recorded change, across all jurisdictions. */
    policyVersion: integer("policy_version").notNull().unique(),
    /** "US-CA", "US-DC", "US-PR": see `lib/eligibility/jurisdictions.ts`. */
    jurisdiction: varchar("jurisdiction", { length: 8 }).notNull(),
    /** The product or market category the row covers. */
    product: varchar("product", { length: 32 }).notNull(),
    /** "ALLOWED" | "RESTRICTED" | "UNREVIEWED" | "SUSPENDED". */
    status: varchar("status", { length: 12 }).notNull(),
    minAge: smallint("min_age").notNull(),
    /** "self_attestation" | "additional_verification". */
    ageAssurance: varchar("age_assurance", { length: 24 }).notNull(),
    /** KYC, AML and sanctions obligations that apply, in counsel's words. */
    obligations: text("obligations"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
    effectiveTo: timestamp("effective_to", { withTimezone: true }),
    legalBasis: text("legal_basis"),
    evidence: text("evidence"),
    reviewer: varchar("reviewer", { length: 128 }).notNull(),
    nextReviewDate: date("next_review_date"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("jurisdiction_policies_lookup_idx").on(t.jurisdiction, t.product, t.policyVersion)],
);

export const eligibilityDecisions = pgTable(
  "eligibility_decisions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** "registration" | "research" | "paper_trading" | "live_trading". */
    action: varchar("action", { length: 16 }).notNull(),
    allowed: boolean("allowed").notNull(),
    reasonCode: varchar("reason_code", { length: 40 }).notNull(),
    /** The age the user is on record as having confirmed, if any. */
    ageThreshold: smallint("age_threshold"),
    attestationVersion: varchar("attestation_version", { length: 16 }),
    termsVersion: varchar("terms_version", { length: 16 }),
    privacyVersion: varchar("privacy_version", { length: 16 }),
    /** Jurisdiction-level result only: never a coordinate. */
    jurisdiction: varchar("jurisdiction", { length: 8 }),
    policyVersion: integer("policy_version"),
    /** The location provider's reference for the check, when there was one. */
    geolocationRef: varchar("geolocation_ref", { length: 128 }),
    /** A provider reference for a policy-required extra check, never a document. */
    verificationRef: varchar("verification_ref", { length: 128 }),
    correlationId: varchar("correlation_id", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("eligibility_decisions_user_idx").on(t.userId, t.createdAt),
    index("eligibility_decisions_reason_idx").on(t.reasonCode, t.createdAt),
  ],
);

export type AgeAttestationEventRow = typeof ageAttestationEvents.$inferSelect;
export type JurisdictionPolicyRow = typeof jurisdictionPolicies.$inferSelect;
export type EligibilityDecisionRow = typeof eligibilityDecisions.$inferSelect;
