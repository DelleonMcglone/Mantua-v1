/**
 * The database read behind a team's games (team-games.ts). Reads only,
 * and only a schedule league's rows: a league with markets (the NFL) is
 * never read here.
 */
import { and, asc, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import { events, leagues, teams } from "../../db/schema/index.ts";
import type { FactsGame } from "./game-facts.ts";
import { SCHEDULE_COVERAGE, type RegistryLeague } from "./registry.ts";
import { CHANGE_NOTE_WINDOW_MS, readRecentChanges } from "./store.ts";
import {
  buildTeamGames,
  findTeam,
  TEAM_RESULTS,
  TEAM_UPCOMING,
  type TeamGames,
} from "./team-games.ts";

/** A scheduled game this long past its start was never closed out. */
const STALE_AFTER_MS = 12 * 60 * 60_000;

export async function readTeamGames(
  db: DB,
  league: RegistryLeague,
  want: { name: string; abbreviation: string | null },
  now: number = Date.now(),
): Promise<TeamGames | null> {
  const leagueRow = await db.query.leagues.findFirst({
    where: and(eq(leagues.slug, league.leagueId), eq(leagues.coverage, SCHEDULE_COVERAGE)),
  });
  if (!leagueRow) return null;
  const name = want.name.trim();
  const abbr = want.abbreviation?.trim() ?? "";
  // Candidates by either name or abbreviation, case as stored or not:
  // the choice between them is made in one place (findTeam).
  const candidates = await db
    .select({ key: teams.key, name: teams.name, abbreviation: teams.abbreviation })
    .from(teams)
    .where(eq(teams.leagueId, leagueRow.id));
  const team = findTeam(candidates, { name, abbreviation: abbr === "" ? null : abbr });
  if (!team) return null;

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
    timeTbd: events.timeTbd,
    homeRank: events.homeRank,
    awayRank: events.awayRank,
    broadcast: events.broadcast,
    liveDetail: events.liveDetail,
    finalDetail: events.finalDetail,
    homeShootout: events.homeShootout,
    awayShootout: events.awayShootout,
  };
  const involves = or(eq(events.homeTeamKey, team.key), eq(events.awayTeamKey, team.key));
  const base = () =>
    db
      .select(select)
      .from(events)
      .leftJoin(homeTeams, eq(events.homeTeamId, homeTeams.id))
      .leftJoin(awayTeams, eq(events.awayTeamId, awayTeams.id));
  const [finals, ahead] = await Promise.all([
    base()
      .where(
        and(
          eq(events.leagueId, leagueRow.id),
          involves,
          eq(events.status, "final"),
          lt(events.startsAt, new Date(now)),
        ),
      )
      .orderBy(desc(events.startsAt))
      // A final without a score is skipped, so read a few more than shown.
      .limit(TEAM_RESULTS * 2),
    base()
      .where(
        and(
          eq(events.leagueId, leagueRow.id),
          involves,
          inArray(events.status, ["scheduled", "in_progress", "postponed"]),
          gte(events.startsAt, new Date(now - STALE_AFTER_MS)),
        ),
      )
      .orderBy(asc(events.startsAt))
      .limit(TEAM_UPCOMING * 2),
  ]);
  const games: FactsGame[] = [...finals, ...ahead].map((r) => ({
    ...r,
    startsAt: r.startsAt.getTime(),
  }));
  // The same change log and window the games page reads for its notes.
  const changes = await readRecentChanges(db, league, now - CHANGE_NOTE_WINDOW_MS);
  return buildTeamGames(league.leagueId, team, games, now, STALE_AFTER_MS, changes);
}
