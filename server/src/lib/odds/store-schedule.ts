/**
 * Task 001 (D-152) — the schedule write: nflverse rows upserted by
 * `game_id`. Kickoffs, scores and the ESPN id refresh on every run (games
 * move, finals land); the id and the team keys never change.
 */

import { sql } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { CanonicalGame } from "./schedule.ts";

const CHUNK = 200;
const chunks = <T>(rows: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
};

/** Upsert the schedule rows (scores and kickoffs refresh; the id never changes). */
export async function upsertCanonicalGames(
  db: DB,
  games: readonly CanonicalGame[],
): Promise<number> {
  for (const part of chunks(games)) {
    await db
      .insert(canonicalGames)
      .values(
        part.map((g) => ({
          gameId: g.gameId,
          season: g.season,
          week: g.week,
          seasonType: g.seasonType,
          homeTeamKey: g.homeTeamKey,
          awayTeamKey: g.awayTeamKey,
          kickoffAt: new Date(g.kickoffMs),
          neutralSite: g.neutral,
          espnEventId: g.espnId,
          homeScore: g.homeScore,
          awayScore: g.awayScore,
        })),
      )
      .onConflictDoUpdate({
        target: canonicalGames.gameId,
        set: {
          kickoffAt: sql`excluded.kickoff_at`,
          homeScore: sql`excluded.home_score`,
          awayScore: sql`excluded.away_score`,
          espnEventId: sql`excluded.espn_event_id`,
          updatedAt: sql`now()`,
        },
      });
  }
  return games.length;
}
