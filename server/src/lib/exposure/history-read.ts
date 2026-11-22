/**
 * Task 024 — the games a correlation model is fitted on, from stored
 * data: every finished game outside the vault with a market consensus
 * probability from before its kickoff, and its result. The error being
 * correlated is that of the probability in production; with no model
 * approved (D-163) that is the market consensus itself. A tie has no
 * winner and is left out. Read-only.
 */

import { and, isNotNull, lt } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import { getConsensus } from "../odds/read.ts";
import { isVaultSeason } from "../vault/seasons.ts";
import type { GameError } from "./pairs.ts";

export const HISTORY_SOURCE =
  "the market consensus before kickoff (the probability in production under D-163)";

/**
 * @param db the Drizzle client
 * @param now unix ms: only games that kicked off before it
 * @returns one row per finished, non-vault game with a consensus before kickoff
 */
export async function gameErrors(db: DB, now: number): Promise<GameError[]> {
  const g = canonicalGames;
  const games = await db
    .select()
    .from(g)
    .where(and(isNotNull(g.homeScore), isNotNull(g.awayScore), lt(g.kickoffAt, new Date(now))));
  const out: GameError[] = [];
  for (const x of games) {
    if (isVaultSeason(x.season) || x.homeScore === null || x.awayScore === null) continue;
    if (x.homeScore === x.awayScore) continue;
    const c = await getConsensus(db, x.gameId, new Date(x.kickoffAt.getTime() - 1));
    const p = c ? Number(c.homeProb) : NaN;
    if (!(p > 0 && p < 1)) continue;
    out.push({
      season: x.season,
      week: x.seasonType === "POST" ? 100 + x.week : x.week,
      gameId: x.gameId,
      home: x.homeTeamKey,
      away: x.awayTeamKey,
      pHome: p,
      homeWon: x.homeScore > x.awayScore,
    });
  }
  return out.sort(
    (a, b) => a.season - b.season || a.week - b.week || a.gameId.localeCompare(b.gameId),
  );
}
