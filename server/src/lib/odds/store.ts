/**
 * Task 001 (D-152) — the feed's writes, all idempotent.
 *
 * Raw and no-vig rows insert with ON CONFLICT DO NOTHING on their natural
 * keys; a consensus row upserts (a recomputation replaces the same key);
 * the mapping upserts (the schedule in `store-schedule.ts`); a fetch is recorded once per
 * requested timestamp. Inserts are chunked so a 1,200-row snapshot never
 * exceeds the parameter limit. Nothing here deletes.
 */

import { and, eq, sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { oddsSnapshotFetches, type NewOddsFetchRow } from "../../db/schema/odds-fetches.ts";
import { gameMapping } from "../../db/schema/odds-games.ts";
import {
  consensusProbabilities,
  noVigProbabilities,
  rawOddsSnapshots,
} from "../../db/schema/odds-snapshots.ts";
import type { MatchResult } from "./game-match.ts";
import type { OddsEvent } from "./provider.ts";
import type { DerivedRows } from "./rows.ts";

const CHUNK = 200;
const chunks = <T>(rows: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
};

/** Upsert what each provider event matched; a later snapshot may improve an earlier verdict. */
export async function upsertGameMappings(
  db: DB,
  provider: string,
  events: readonly OddsEvent[],
  matches: readonly MatchResult[],
): Promise<void> {
  const byId = new Map(events.map((e) => [e.providerEventId, e]));
  const rows = matches.flatMap((m) => {
    const e = byId.get(m.providerEventId);
    if (!e) return [];
    return [
      {
        provider,
        providerEventId: m.providerEventId,
        canonicalGameId: m.canonicalGameId,
        status: m.status,
        matchMethod: m.method,
        providerHomeName: e.homeTeamName,
        providerAwayName: e.awayTeamName,
        providerCommenceAt: new Date(e.commenceMs),
        homeAwaySwapped: m.homeAwaySwapped,
        kickoffDeltaMinutes: m.kickoffDeltaMinutes,
        detail: m.detail,
      },
    ];
  });
  for (const part of chunks(rows)) {
    await db
      .insert(gameMapping)
      .values(part)
      .onConflictDoUpdate({
        target: [gameMapping.provider, gameMapping.providerEventId],
        set: {
          canonicalGameId: sql`excluded.canonical_game_id`,
          status: sql`excluded.status`,
          matchMethod: sql`excluded.match_method`,
          providerCommenceAt: sql`excluded.provider_commence_at`,
          homeAwaySwapped: sql`excluded.home_away_swapped`,
          kickoffDeltaMinutes: sql`excluded.kickoff_delta_minutes`,
          detail: sql`excluded.detail`,
          updatedAt: sql`now()`,
        },
      });
  }
}

/** Insert the derived rows; duplicates are no-ops, consensus recomputations replace. */
export async function insertDerivedRows(db: DB, rows: DerivedRows): Promise<void> {
  for (const part of chunks(rows.raw)) {
    await db.insert(rawOddsSnapshots).values(part).onConflictDoNothing();
  }
  for (const part of chunks(rows.noVig)) {
    await db.insert(noVigProbabilities).values(part).onConflictDoNothing();
  }
  for (const part of chunks(rows.consensus)) {
    await db
      .insert(consensusProbabilities)
      .values(part)
      .onConflictDoUpdate({
        target: [
          consensusProbabilities.canonicalGameId,
          consensusProbabilities.asOf,
          consensusProbabilities.provider,
          consensusProbabilities.aggregateMethod,
          consensusProbabilities.noVigMethod,
        ],
        set: {
          homeProb: sql`excluded.home_prob`,
          awayProb: sql`excluded.away_prob`,
          bookCount: sql`excluded.book_count`,
          books: sql`excluded.books`,
          flags: sql`excluded.flags`,
          computedAt: sql`now()`,
        },
      });
  }
}

/** Record one provider call; a repeat of the same request is a no-op. */
export async function recordFetch(db: DB, row: NewOddsFetchRow): Promise<void> {
  await db.insert(oddsSnapshotFetches).values(row).onConflictDoNothing();
}

/** Has this (provider, mode, requested time) been fetched? */
export async function wasFetched(
  db: DB,
  provider: string,
  mode: string,
  requestedAt: Date,
): Promise<boolean> {
  const rows = await db
    .select({ id: oddsSnapshotFetches.id })
    .from(oddsSnapshotFetches)
    .where(
      and(
        eq(oddsSnapshotFetches.provider, provider),
        eq(oddsSnapshotFetches.mode, mode),
        eq(oddsSnapshotFetches.requestedAt, requestedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
