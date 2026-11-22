/**
 * Task 016 — fee schedule versions in Postgres: the versions the monitor
 * detected, merged with the reviewed data file to give every known
 * version of a venue; the detected ones awaiting review; acknowledgement.
 */

import { and, asc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { feeScheduleVersions } from "../../db/schema/fee-schedules.ts";
import type { CostModel } from "../ev/costs.ts";
import { costModel } from "./model.ts";
import type { FeeDiff } from "./monitor.ts";
import { fileVersions, type FeeVersion } from "./schedule.ts";

/**
 * Every known version of a venue: the data file's, then the detected ones.
 * @param db the Drizzle client
 * @param venue the venue
 */
export async function versionsOf(db: DB, venue: string): Promise<FeeVersion[]> {
  const rows = await db
    .select()
    .from(feeScheduleVersions)
    .where(eq(feeScheduleVersions.venue, venue))
    .orderBy(asc(feeScheduleVersions.version));
  return [
    ...fileVersions(venue),
    ...rows.map((r) => ({
      ...(r.schedule as FeeVersion),
      version: r.version,
      validFrom: r.validFrom.getTime(),
      retrievedAt: r.retrievedAt.getTime(),
      review: "detected" as const,
    })),
  ];
}

/** Append a detected version (a version number already stored is left alone). */
export async function saveDetected(
  db: DB,
  venue: string,
  v: FeeVersion,
  diff: FeeDiff[],
): Promise<void> {
  await db
    .insert(feeScheduleVersions)
    .values({
      venue,
      version: v.version,
      validFrom: new Date(v.validFrom),
      retrievedAt: new Date(v.retrievedAt),
      schedule: v,
      diff,
      reviewStatus: "detected",
    })
    .onConflictDoNothing();
}

/** Detected versions not yet acknowledged, for the alert. */
export async function feeVersionsAwaitingReview(db: DB) {
  const rows = await db
    .select()
    .from(feeScheduleVersions)
    .where(eq(feeScheduleVersions.reviewStatus, "detected"));
  return rows.map((r) => ({ venue: r.venue, version: r.version, diff: r.diff as FeeDiff[] }));
}

/** The owner has reviewed a detected version; the alert clears. */
export async function acknowledgeFeeVersion(db: DB, venue: string, version: number): Promise<void> {
  await db
    .update(feeScheduleVersions)
    .set({ reviewStatus: "acknowledged" })
    .where(and(eq(feeScheduleVersions.venue, venue), eq(feeScheduleVersions.version, version)));
}

/**
 * The cost model for Task 014's `expected_value`, with every venue's
 * versions loaded once.
 * @param db the Drizzle client
 * @param venues the venues to price
 */
export async function costModelFromDb(
  db: DB,
  venues: readonly string[] = ["polymarket"],
): Promise<CostModel> {
  const loaded = new Map<string, FeeVersion[]>();
  for (const v of venues) loaded.set(v, await versionsOf(db, v));
  return costModel((venue) => loaded.get(venue) ?? []);
}
