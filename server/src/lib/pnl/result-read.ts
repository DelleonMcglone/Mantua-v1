/**
 * Task 026 — a game's final score as it was known at a time, for the loss
 * limits. The schedule (`canonical_games`) keeps the score but not when it
 * was learned. The append-only game revisions (`event_revisions`) keep both,
 * so a past time can be read again and gives the same answer. Read-only.
 */

import { and, eq, gte, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { eventRevisions } from "../../db/schema/event-revisions.ts";
import { events } from "../../db/schema/markets.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { GameResult } from "../contract-spec/settlement.ts";
import { copyAt } from "../sports/event-revisions.ts";

/** The same two teams never meet twice this close together. */
const SAME_GAME_MS = 2 * 86_400_000;

/**
 * @param db the Drizzle client
 * @param gameId the game's id in the schedule
 * @param asOf unix ms
 * @returns the final score stored by as_of, or null when none was
 */
export async function resultAt(db: DB, gameId: string, asOf: number): Promise<GameResult | null> {
  const g = (
    await db.select().from(canonicalGames).where(eq(canonicalGames.gameId, gameId)).limit(1)
  ).at(0);
  if (!g) return null;
  const teams = [g.homeTeamKey, g.awayTeamKey];
  const kickoff = g.kickoffAt.getTime();
  const rows = await db
    .select({ home: events.homeTeamKey, revision: eventRevisions })
    .from(eventRevisions)
    .innerJoin(events, eq(events.id, eventRevisions.eventId))
    .where(
      and(
        inArray(events.homeTeamKey, teams),
        inArray(events.awayTeamKey, teams),
        gte(events.startsAt, new Date(kickoff - SAME_GAME_MS)),
        lte(events.startsAt, new Date(kickoff + SAME_GAME_MS)),
        lte(eventRevisions.observedAt, new Date(asOf)),
      ),
    );
  // a game may have a row per provider: each row's copy at as_of, then the latest final one
  const copies = [...new Set(rows.map((r) => r.revision.eventId))].flatMap((id) => {
    const mine = rows.filter((r) => r.revision.eventId === id);
    const copy = copyAt(
      mine.map((r) => r.revision),
      new Date(asOf),
    );
    return copy?.status === "final" ? [{ copy, home: mine[0].home }] : [];
  });
  const last = copies.sort((a, b) => +b.copy.observedAt - +a.copy.observedAt).at(0);
  if (!last || last.copy.homeScore === null || last.copy.awayScore === null) return null;
  const { homeScore, awayScore } = last.copy;
  const same = last.home === g.homeTeamKey;
  return {
    status: "final",
    homeScore: same ? homeScore : awayScore,
    awayScore: same ? awayScore : homeScore,
    overtime: null,
  };
}
