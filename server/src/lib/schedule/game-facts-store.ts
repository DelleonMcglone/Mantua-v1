/**
 * The database read behind a schedule game's facts (game-facts.ts). Reads
 * only: the game, and the finished games of its league that involve either
 * side. A game of a league that is not a schedule league is never read.
 */
import { and, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import { events, leagueSeasons, leagues, teams } from "../../db/schema/index.ts";
import { buildGameFacts, type FactsGame, type GameFacts, type RecordGame } from "./game-facts.ts";
import { SCHEDULE_COVERAGE, type RegistryLeague } from "./registry.ts";
import { readStandings } from "./standings-store.ts";
import { standingApplies, teamStanding } from "./standings.ts";

/** Enough finals to fill both sides' recent results and their meetings. */
const FINALS_LIMIT = 60;
/** More than two sides can play in a season (baseball: 162 each). */
const SEASON_FINALS_LIMIT = 500;

export async function readGameFacts(
  db: DB,
  league: RegistryLeague,
  providerEventId: string,
  now: number = Date.now(),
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
    finalDetail: events.finalDetail,
    homeShootout: events.homeShootout,
    awayShootout: events.awayShootout,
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
  // The season's stored finals for both sides, for their records. The
  // season's start comes from the league's row; without one, nothing is
  // counted, because games of an earlier season could be stored too.
  const season = await db.query.leagueSeasons.findFirst({
    where: eq(leagueSeasons.leagueSlug, league.leagueId),
  });
  const seasonStart = season?.seasonStartsAt?.getTime() ?? null;
  const seasonFinals: RecordGame[] =
    keys.length === 0 || seasonStart === null
      ? []
      : (
          await db
            .select({
              startsAt: events.startsAt,
              homeTeamKey: events.homeTeamKey,
              awayTeamKey: events.awayTeamKey,
              homeScore: events.homeScore,
              awayScore: events.awayScore,
              seasonType: events.seasonType,
            })
            .from(events)
            .where(
              and(
                eq(events.leagueId, row.leagueId),
                eq(events.status, "final"),
                gte(events.startsAt, new Date(seasonStart)),
                lt(events.startsAt, row.startsAt),
                or(inArray(events.homeTeamKey, keys), inArray(events.awayTeamKey, keys)),
              ),
            )
            .orderBy(desc(events.startsAt))
            .limit(SEASON_FINALS_LIMIT)
        ).map((r) => ({ ...r, startsAt: r.startsAt.getTime() }));
  const game = toGame(row);
  const facts = buildGameFacts(league.leagueId, game, finals.map(toGame), {
    finals: seasonFinals,
    startsAt: seasonStart,
  });
  // Each side's line in the stored table, when the table is this season's
  // and the game is still to be played or in play.
  const standings = await readStandings(db, league.leagueId);
  const applies =
    standings !== null &&
    standingApplies(
      standings,
      game,
      season
        ? {
            label: season.season,
            startsAt: seasonStart,
            endsAt: season.seasonEndsAt?.getTime() ?? null,
          }
        : null,
      now,
    );
  if (standings && applies) {
    facts.home.standing = teamStanding(standings, {
      name: game.homeTeam,
      abbreviation: game.homeAbbreviation,
    });
    facts.away.standing = teamStanding(standings, {
      name: game.awayTeam,
      abbreviation: game.awayAbbreviation,
    });
  }
  return facts;
}
