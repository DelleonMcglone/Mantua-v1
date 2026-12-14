/**
 * The database read behind a schedule game's facts (game-facts.ts). Reads
 * only: the game, and the finished games of its league that involve either
 * side. A game of a league that is not a schedule league is never read.
 */
import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import { events, leagues, teams } from "../../db/schema/index.ts";
import { buildGameFacts, type FactsGame, type GameFacts } from "./game-facts.ts";
import { SCHEDULE_COVERAGE, type RegistryLeague } from "./registry.ts";

/** Enough finals to fill both sides' recent results and their meetings. */
const FINALS_LIMIT = 60;

export async function readGameFacts(
  db: DB,
  league: RegistryLeague,
  providerEventId: string,
): Promise<GameFacts | null> {
  const homeTeams = alias(teams, "home_teams");
  const awayTeams = alias(teams, "away_teams");
  const select = {
    providerEventId: events.providerEventId,
    startsAt: events.startsAt,
    status: events.status,
    homeTeamKey: events.homeTeamKey,
    awayTeamKey: events.awayTeamKey,
    homeTeam: events.homeTeam,
    awayTeam: events.awayTeam,
    homeAbbreviation: homeTeams.abbreviation,
    awayAbbreviation: awayTeams.abbreviation,
    homeScore: events.homeScore,
    awayScore: events.awayScore,
    venueName: events.venueName,
    neutralSite: events.neutralSite,
    leagueId: events.leagueId,
  };
  const toGame = (r: {
    [K in keyof typeof select]: K extends "startsAt" ? Date : unknown;
  }): FactsGame => ({ ...(r as unknown as FactsGame), startsAt: r.startsAt.getTime() });

  const found = await db
    .select(select)
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .leftJoin(homeTeams, eq(events.homeTeamId, homeTeams.id))
    .leftJoin(awayTeams, eq(events.awayTeamId, awayTeams.id))
    .where(
      and(
        eq(leagues.slug, league.leagueId),
        eq(leagues.coverage, SCHEDULE_COVERAGE),
        eq(events.providerEventId, providerEventId),
      ),
    )
    .limit(1);
  const row = found.at(0);
  if (!row) return null;
  const keys = [row.homeTeamKey, row.awayTeamKey].filter((k): k is string => k !== null);
  const finals =
    keys.length === 0
      ? []
      : await db
          .select(select)
          .from(events)
          .leftJoin(homeTeams, eq(events.homeTeamId, homeTeams.id))
          .leftJoin(awayTeams, eq(events.awayTeamId, awayTeams.id))
          .where(
            and(
              eq(events.leagueId, row.leagueId),
              eq(events.status, "final"),
              lt(events.startsAt, row.startsAt),
              or(inArray(events.homeTeamKey, keys), inArray(events.awayTeamKey, keys)),
            ),
          )
          .orderBy(desc(events.startsAt))
          .limit(FINALS_LIMIT);
  return buildGameFacts(league.leagueId, toGame(row), finals.map(toGame));
}
