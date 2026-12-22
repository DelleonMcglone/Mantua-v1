/**
 * Track D1 — append-only revisions of a game's status and score.
 *
 * Each ingest pass hands the rows it wrote (their stored values after the
 * write) to `recordEventRevisions`. A revision is added only when the
 * game's (status, home score, away score, start) hash differs from its
 * latest revision, so a re-read of the same copy adds nothing while a
 * correction (a final score changed, a final reopened) is kept beside the
 * copy it replaced. Best-effort: a failed write is logged and never fails
 * or slows the ingest that called it.
 */

import { createHash } from "node:crypto";
import { inArray, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { eventRevisions } from "../../db/schema/event-revisions.ts";
import { logger } from "../logger.ts";

export interface EventCopy {
  eventId: string;
  provider: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  startsAt: Date;
  /** The feed's own time for this copy, when it gives one. */
  sourceTime?: Date | null;
}

/** sha256 of the fields a revision tracks, in a fixed order. */
export function eventContentHash(c: EventCopy): string {
  return createHash("sha256")
    .update(JSON.stringify([c.status, c.homeScore, c.awayScore, c.startsAt.toISOString()]))
    .digest("hex");
}

/**
 * The copies that differ from each game's latest stored revision. Within
 * one batch only the last copy of a game counts. Pure.
 * @param latest event id → content hash of its latest revision
 */
export function revisionsToWrite(
  latest: ReadonlyMap<string, string>,
  copies: readonly EventCopy[],
): (EventCopy & { contentHash: string })[] {
  const last = new Map<string, EventCopy>();
  for (const c of copies) last.set(c.eventId, c);
  return [...last.values()].flatMap((c) => {
    const contentHash = eventContentHash(c);
    return latest.get(c.eventId) === contentHash ? [] : [{ ...c, contentHash }];
  });
}

async function latestHashes(
  db: Pick<DB, "selectDistinctOn" | "insert">,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([eventRevisions.eventId], {
      eventId: eventRevisions.eventId,
      contentHash: eventRevisions.contentHash,
      availableAt: eventRevisions.availableAt,
    })
    .from(eventRevisions)
    .where(inArray(eventRevisions.eventId, [...ids]))
    .orderBy(
      eventRevisions.eventId,
      sql`${eventRevisions.observedAt} desc`,
      sql`${eventRevisions.id} desc`,
    );
  // Re-observe legacy copies once without assigning a past availability.
  return new Map(rows.filter((r) => r.availableAt !== null).map((r) => [r.eventId, r.contentHash]));
}

/** @returns how many revisions were added (0 on failure) */
export async function recordEventRevisions(
  db: Pick<DB, "selectDistinctOn" | "insert">,
  copies: readonly EventCopy[],
): Promise<number> {
  if (copies.length === 0) return 0;
  try {
    const ids = [...new Set(copies.map((c) => c.eventId))];
    const rows = revisionsToWrite(await latestHashes(db, ids), copies);
    if (rows.length === 0) return 0;
    await db.insert(eventRevisions).values(
      rows.map((r) => ({
        eventId: r.eventId,
        provider: r.provider,
        status: r.status,
        homeScore: r.homeScore,
        awayScore: r.awayScore,
        startsAt: r.startsAt,
        contentHash: r.contentHash,
        sourceTime: r.sourceTime ?? null,
      })),
    );
    return rows.length;
  } catch (err) {
    logger.warn({ err, events: copies.length }, "event revisions: write failed");
    return 0;
  }
}

/**
 * A game's copy as known at a time: the latest revision observed at or
 * before `at`. Pure.
 * @param revisions one game's revisions, any order
 */
export function copyAt<T extends { observedAt: Date; id: number; availableAt?: Date | null }>(
  revisions: readonly T[],
  at: Date,
): T | null {
  let best: T | null = null;
  for (const r of revisions) {
    if (!(r.observedAt.getTime() <= at.getTime())) continue;
    // Legacy observation-only inputs have no availability field. A stored
    // revision with an explicitly unknown availability cannot prove a cutoff.
    if ("availableAt" in r && !(r.availableAt && r.availableAt.getTime() <= at.getTime())) continue;
    if (
      !best ||
      r.observedAt.getTime() > best.observedAt.getTime() ||
      (r.observedAt.getTime() === best.observedAt.getTime() && r.id > best.id)
    )
      best = r;
  }
  return best;
}
