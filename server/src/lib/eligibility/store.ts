/**
 * The database half of the eligibility service: reads and inserts over the
 * three insert-only tables of migration 0090. No updates, no deletes.
 */
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../../db/client.ts";
import {
  ageAttestationEvents,
  eligibilityDecisions,
  jurisdictionPolicies,
  type JurisdictionPolicyRow,
} from "../../db/schema/eligibility.ts";
import { legalAcceptances } from "../../db/schema/legal.ts";
import { users } from "../../db/schema/users.ts";
import type { AttestationEvent, AttestationKind } from "./attestation.ts";
import type { Product } from "./jurisdictions.ts";
import { logger } from "../logger.ts";
import { locationSource } from "./location.ts";
import { noSources, type DecisionRecord, type EligibilityDeps } from "./service.ts";

export async function readAttestationEvents(userId: string): Promise<AttestationEvent[]> {
  return db
    .select({
      kind: ageAttestationEvents.kind,
      ageThreshold: ageAttestationEvents.ageThreshold,
      attestationVersion: ageAttestationEvents.attestationVersion,
      termsVersion: ageAttestationEvents.termsVersion,
      privacyVersion: ageAttestationEvents.privacyVersion,
      createdAt: ageAttestationEvents.createdAt,
    })
    .from(ageAttestationEvents)
    .where(eq(ageAttestationEvents.userId, userId))
    .orderBy(asc(ageAttestationEvents.createdAt));
}

export interface NewAttestationEvent {
  userId: string;
  kind: AttestationKind;
  source: "user" | "review";
  ageThreshold?: number;
  attestationVersion?: string;
  termsVersion?: string;
  privacyVersion?: string;
  reviewer?: string;
  note?: string;
}

export async function insertAttestationEvent(event: NewAttestationEvent): Promise<void> {
  await db.insert(ageAttestationEvents).values(event);
}

/**
 * A confirmed declaration and the Terms and Privacy acceptances it carries,
 * written together: either all three are on record or none is.
 */
export async function insertConfirmedAttestation(event: {
  userId: string;
  ageThreshold: number;
  attestationVersion: string;
  termsVersion: string;
  privacyVersion: string;
}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(ageAttestationEvents).values({ ...event, kind: "confirmed", source: "user" });
    await tx
      .insert(legalAcceptances)
      .values([
        { userId: event.userId, doc: "terms", version: event.termsVersion },
        { userId: event.userId, doc: "privacy", version: event.privacyVersion },
      ])
      .onConflictDoNothing();
  });
}

export async function readPolicies(product: Product): Promise<JurisdictionPolicyRow[]> {
  return db.select().from(jurisdictionPolicies).where(eq(jurisdictionPolicies.product, product));
}

export type NewPolicy = Omit<
  typeof jurisdictionPolicies.$inferInsert,
  "id" | "policyVersion" | "createdAt"
>;

/**
 * Record a policy change as the next version. The version is taken inside
 * one statement and is unique, so two changes at once cannot share one: the
 * loser fails and is asked to retry.
 */
export async function insertPolicy(policy: NewPolicy): Promise<JurisdictionPolicyRow> {
  const next = sql<number>`(SELECT COALESCE(MAX(${jurisdictionPolicies.policyVersion}), 0) + 1 FROM ${jurisdictionPolicies})`;
  const rows = await db
    .insert(jurisdictionPolicies)
    .values({ ...policy, policyVersion: next })
    .returning();
  const row = rows.at(0);
  if (!row) throw new Error("The policy change was not recorded.");
  return row;
}

export async function insertDecision(row: DecisionRecord): Promise<void> {
  await db.insert(eligibilityDecisions).values(row);
}

export async function userIdByPrivyId(privyUserId: string): Promise<string | null> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.privyUserId, privyUserId))
    .limit(1);
  return rows.at(0)?.id ?? null;
}

/**
 * The service wired to the database and to the location provider in force
 * (`ACTIVE_LOCATION_PROVIDER`, today the deny-all default). A provider
 * failure other than "there is no provider" is logged with its reason and
 * nothing else, so an outage or a rejected report can be alerted on.
 */
export const eligibilityDeps: EligibilityDeps = {
  reads: { attestationEvents: readAttestationEvents, policies: readPolicies },
  sources: {
    ...noSources,
    location: locationSource(undefined, {
      onFailure: (reason, provider) => {
        if (reason !== "NO_PROVIDER") {
          logger.warn({ reason, provider }, "eligibility: location verification failed");
        }
      },
    }),
  },
  record: insertDecision,
};
