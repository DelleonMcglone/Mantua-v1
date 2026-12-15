/**
 * Writes for the historical ingestion: the stored hashes for a season, the
 * insert-only team-game rows, and the run's log row.
 */
import { and, eq } from "drizzle-orm";

import { db } from "../../db/client.ts";
import {
  dataIngestionLogs,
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
  return new Map(rows.map((r) => [`${r.game}:${r.team}`, r.hash] as const));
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

/**
 * The log row and the new team-game rows in one transaction, so a log
 * never claims rows that were not written. A key already stored is left
 * as it is. Returns the log id and the rows written.
 */
export async function recordSeason(
  log: Omit<NewDataIngestionLogRow, "rowsInserted">,
  availableAt: Date,
  rows: readonly TeamGameRow[],
): Promise<{ logId: string; inserted: number }> {
  return db.transaction(async (tx) => {
    const heads = await tx
      .insert(dataIngestionLogs)
      .values({ ...log, rowsInserted: 0 })
      .returning({ id: dataIngestionLogs.id });
    const head = heads.at(0);
    if (head === undefined) throw new Error("ingestion log row not written");
    let inserted = 0;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = rows.slice(i, i + CHUNK).map((r) => ({
        sourceId: log.sourceId,
        leagueSlug: log.leagueSlug,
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
        ingestionLogId: head.id,
      }));
      const out = await tx
        .insert(teamGameStats)
        .values(batch)
        .onConflictDoNothing()
        .returning({ id: teamGameStats.id });
      inserted += out.length;
    }
    await tx
      .update(dataIngestionLogs)
      .set({ rowsInserted: inserted })
      .where(eq(dataIngestionLogs.id, head.id));
    return { logId: head.id, inserted };
  });
}
