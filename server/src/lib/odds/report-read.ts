/**
 * Task 001 (D-152) — the reads behind the report: the schedule for a set
 * of seasons, every mapping row, and the consensus rows (one aggregate
 * and no-vig method) for those games, shaped for `coverageBySeason` and
 * `joinWithConsensus`. Nothing here filters by kickoff: the pure selectors
 * decide what counts as pre-game.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames, gameMapping } from "../../db/schema/odds-games.ts";
import { consensusProbabilities } from "../../db/schema/odds-snapshots.ts";
import type { ConsensusQuery } from "./read.ts";
import type { CoverageInput } from "./report-coverage.ts";

/** NFL season label for a date: the year a season starts (Sept–Feb). */
export function seasonOf(date: Date): number {
  return date.getUTCMonth() >= 2 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
}

/** A schedule row with what the join needs beyond coverage. */
export interface ReportGame {
  gameId: string;
  season: number;
  seasonType: string;
  kickoffMs: number;
  homeScore: number | null;
  awayScore: number | null;
  homeTeamKey: string;
  awayTeamKey: string;
  espnId: string | null;
  week: number;
}

export interface ReportInput extends Omit<CoverageInput, "games"> {
  games: ReportGame[];
}

export async function readCoverageInput(
  db: DB,
  seasons: readonly number[],
  q: ConsensusQuery = {},
): Promise<ReportInput> {
  const games = (
    await db
      .select()
      .from(canonicalGames)
      .where(inArray(canonicalGames.season, [...seasons]))
  ).map((g) => ({
    gameId: g.gameId,
    season: g.season,
    seasonType: g.seasonType,
    kickoffMs: g.kickoffAt.getTime(),
    homeScore: g.homeScore,
    awayScore: g.awayScore,
    homeTeamKey: g.homeTeamKey,
    awayTeamKey: g.awayTeamKey,
    espnId: g.espnEventId,
    week: g.week,
  }));
  const mapping = (await db.select().from(gameMapping)).map((m) => ({
    gameId: m.canonicalGameId,
    status: m.status,
    season: seasonOf(m.providerCommenceAt),
  }));
  const ids = games.map((g) => g.gameId);
  const consensus =
    ids.length === 0
      ? []
      : (
          await db
            .select()
            .from(consensusProbabilities)
            .where(
              and(
                inArray(consensusProbabilities.canonicalGameId, ids),
                eq(consensusProbabilities.provider, q.provider ?? "the-odds-api"),
                eq(consensusProbabilities.aggregateMethod, q.aggregate ?? "median"),
                eq(consensusProbabilities.noVigMethod, q.noVig ?? "proportional"),
              ),
            )
        ).map((c) => ({
          gameId: c.canonicalGameId,
          asOfMs: c.asOf.getTime(),
          kickoffMs: c.kickoffAt.getTime(),
          homeProb: Number(c.homeProb),
          bookCount: c.bookCount,
          flags: c.flags,
        }));
  return { games, mapping, consensus };
}
