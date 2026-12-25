/**
 * Task 026 — a game's final score as it was known at a time, for the loss
 * limits. The schedule (`canonical_games`) keeps the score but not when it
 * was learned. The append-only game revisions (`event_revisions`) keep both,
 * so a past time can be read again and gives the same answer. The same rule as
 * `copyAt` (`sports/event-revisions.ts`), which is not imported: risk status is
 * read where nothing that writes the feed may be reached. Read-only.
 */

import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { eventRevisions } from "../../db/schema/event-revisions.ts";
import { events } from "../../db/schema/markets.ts";
import { canonicalGames } from "../../db/schema/odds-games.ts";
import type { GameResult } from "../contract-spec/settlement.ts";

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
        // both times: a revision with no known availability proves no cutoff
        lte(eventRevisions.observedAt, new Date(asOf)),
        lte(eventRevisions.availableAt, new Date(asOf)),
      ),
    )
    .orderBy(asc(eventRevisions.observedAt), asc(eventRevisions.id));
  // a game may have a row per provider: each row's copy at as_of, then the latest final one
  const copies = new Map(rows.map((r) => [r.revision.eventId, r]));
  const last = [...copies.values()]
    .filter((r) => r.revision.status === "final")
    .sort((a, b) => +a.revision.observedAt - +b.revision.observedAt)
    .at(-1);
  if (!last || last.revision.homeScore === null || last.revision.awayScore === null) return null;
  const { homeScore, awayScore } = last.revision;
  const same = last.home === g.homeTeamKey;
  return {
    status: "final",
    homeScore: same ? homeScore : awayScore,
    awayScore: same ? awayScore : homeScore,
    overtime: null,
  };
}
