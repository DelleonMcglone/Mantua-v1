/**
 * Writes for the historical ingestion: the stored hashes for a season, the
 * insert-only team-game rows and the source's corrections to them, and the
 * run's log row.
 */
import { and, asc, eq } from "drizzle-orm";

import { db } from "../../db/client.ts";
import {
  dataIngestionLogs,
  teamGameStatRevisions,
  teamGameStats,
  type NewDataIngestionLogRow,
} from "../../db/schema/index.ts";
import type { TeamGameRow } from "./team-box.ts";

const CHUNK = 500;

export async function storedHashes(sourceId: string, season: number): Promise<Map<string, string>> {
  const rows = await db
    .select({
      game: teamGameStats.providerGameId,
      team: teamGameStats.providerTeamId,
      hash: teamGameStats.contentHash,
    })
    .from(teamGameStats)
    .where(and(eq(teamGameStats.sourceId, sourceId), eq(teamGameStats.season, season)));
  const hashes = new Map(rows.map((r) => [`${r.game}:${r.team}`, r.hash] as const));
  // A stored correction is the row's latest copy: compare against it, so a
  // correction is written once, not again on every re-read.
  const revisions = await db
    .select({
      game: teamGameStatRevisions.providerGameId,
      team: teamGameStatRevisions.providerTeamId,
      hash: teamGameStatRevisions.contentHash,
    })
    .from(teamGameStatRevisions)
    .where(
      and(eq(teamGameStatRevisions.sourceId, sourceId), eq(teamGameStatRevisions.season, season)),
    )
    .orderBy(asc(teamGameStatRevisions.availableAt), asc(teamGameStatRevisions.ingestedAt));
  for (const r of revisions) hashes.set(`${r.game}:${r.team}`, r.hash);
  return hashes;
}

/** A run that stored nothing (fetch or parse failed, or a dry check). */
export async function writeLog(row: NewDataIngestionLogRow): Promise<string> {
  const out = await db
    .insert(dataIngestionLogs)
    .values(row)
    .returning({ id: dataIngestionLogs.id });
  const id = out.at(0)?.id;
  if (id === undefined) throw new Error("ingestion log row not written");
  return id;
}

/** A parsed row as a stored row, for either table. */
function toStored(
  r: TeamGameRow,
  sourceId: string,
  leagueSlug: string,
  availableAt: Date,
  logId: string,
) {
  return {
    sourceId,
    leagueSlug,
    season: r.season,
    seasonType: r.seasonType,
    providerGameId: r.providerGameId,
    providerTeamId: r.providerTeamId,
    providerOpponentId: r.providerOpponentId,
    teamAbbreviation: r.teamAbbreviation,
    isHome: r.isHome,
    teamScore: r.teamScore,
    opponentScore: r.opponentScore,
    stats: r.stats,
    contentHash: r.contentHash,
    gameStartsAt: r.gameStartsAt,
    startTimeKnown: r.startTimeKnown,
    availableAt,
    ingestionLogId: logId,
  };
}

/**
 * The log row, the new team-game rows and the corrected ones in one
 * transaction, so a log never claims rows that were not written. A key
 * already stored is left as it is; its correction goes to
 * `team_game_stat_revisions`. Returns the log id, the new rows written and
 * the corrections written.
 */
export async function recordSeason(
  log: Omit<NewDataIngestionLogRow, "rowsInserted">,
  availableAt: Date,
  rows: readonly TeamGameRow[],
  revised: readonly TeamGameRow[] = [],
): Promise<{ logId: string; inserted: number; revisionsStored: number }> {
  return db.transaction(async (tx) => {
    const heads = await tx
      .insert(dataIngestionLogs)
      .values({ ...log, rowsInserted: 0 })
      .returning({ id: dataIngestionLogs.id });
    const head = heads.at(0);
    if (head === undefined) throw new Error("ingestion log row not written");
    let inserted = 0;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = rows
        .slice(i, i + CHUNK)
        .map((r) => toStored(r, log.sourceId, log.leagueSlug, availableAt, head.id));
      const out = await tx
        .insert(teamGameStats)
        .values(batch)
        .onConflictDoNothing()
        .returning({ id: teamGameStats.id });
      inserted += out.length;
    }
    let revisionsStored = 0;
    for (let i = 0; i < revised.length; i += CHUNK) {
      const batch = revised
        .slice(i, i + CHUNK)
        .map((r) => toStored(r, log.sourceId, log.leagueSlug, availableAt, head.id));
      const out = await tx
        .insert(teamGameStatRevisions)
        .values(batch)
        .onConflictDoNothing()
        .returning({ id: teamGameStatRevisions.id });
      revisionsStored += out.length;
    }
    await tx
      .update(dataIngestionLogs)
      .set({ rowsInserted: inserted })
      .where(eq(dataIngestionLogs.id, head.id));
    return { logId: head.id, inserted, revisionsStored };
  });
}
