/**
 * Task 013 — the spec version store in Postgres (migration 0043):
 * append versions, read the latest per contract, and `getSpec(contract,
 * as_of)`: the version whose `valid_from` is at or before `as_of`, so a
 * query never applies rules Mantua had not yet seen.
 */

import { and, desc, eq, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { contractSpecVersions } from "../../db/schema/contract-spec.ts";
import type { VenueId } from "../venue-data/model.ts";
import type { ContractSpec } from "./model.ts";
import type { SpecRow } from "./spec-sync.ts";
import type { ReviewStatus, SpecDiff } from "./versioning.ts";

type Row = typeof contractSpecVersions.$inferSelect;

const toSpecRow = (r: Row): SpecRow => ({
  contractId: r.contractId,
  version: r.version,
  validFrom: r.validFrom.getTime(),
  rawHash: r.rawHash,
  spec: r.spec as ContractSpec,
  complete: r.complete,
  missing: r.missing as string[],
  diff: r.diff as SpecDiff | null,
  reviewStatus: r.reviewStatus as ReviewStatus,
});

/** Append one version. */
export async function saveSpecVersion(db: DB, venue: VenueId, r: SpecRow): Promise<void> {
  await db
    .insert(contractSpecVersions)
    .values({
      venue,
      contractId: r.contractId,
      version: r.version,
      validFrom: new Date(r.validFrom),
      rawHash: r.rawHash,
      spec: r.spec,
      complete: r.complete,
      missing: r.missing,
      diff: r.diff,
      reviewStatus: r.reviewStatus,
    })
    .onConflictDoNothing();
}

/** The latest version per contract. */
export async function latestSpecVersions(
  db: DB,
  venue: VenueId,
  ids: string[],
): Promise<Map<string, SpecRow>> {
  if (ids.length === 0) return new Map();
  const t = contractSpecVersions;
  const rows = await db
    .selectDistinctOn([t.contractId])
    .from(t)
    .where(and(eq(t.venue, venue), inArray(t.contractId, ids)))
    .orderBy(t.contractId, desc(t.version));
  return new Map(rows.map((r) => [r.contractId, toSpecRow(r)]));
}

/**
 * The spec in force at a time.
 * @param db the Drizzle client
 * @param contractId the venue contract id
 * @param asOf unix ms
 * @returns the version valid at `asOf`, or null when none was known yet
 */
export async function getSpec(db: DB, contractId: string, asOf: number): Promise<SpecRow | null> {
  const t = contractSpecVersions;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.contractId, contractId), lte(t.validFrom, new Date(asOf))))
    .orderBy(desc(t.validFrom), desc(t.version))
    .limit(1);
  const r = rows.at(0);
  return r ? toSpecRow(r) : null;
}

/** Versions whose rules text changed and await the owner's review. */
export async function specsAwaitingReview(db: DB): Promise<SpecRow[]> {
  const rows = await db
    .select()
    .from(contractSpecVersions)
    .where(eq(contractSpecVersions.reviewStatus, "changed_review"));
  return rows.map(toSpecRow);
}

/**
 * The owner has reviewed a changed version.
 * @param db the Drizzle client
 * @param contractId the contract
 * @param version the version reviewed
 */
export async function acknowledgeSpecVersion(
  db: DB,
  contractId: string,
  version: number,
): Promise<void> {
  const t = contractSpecVersions;
  await db
    .update(t)
    .set({ reviewStatus: "acknowledged" })
    .where(
      and(
        eq(t.contractId, contractId),
        eq(t.version, version),
        eq(t.reviewStatus, "changed_review"),
      ),
    );
}
