/**
 * The database half of the Featured Matchup: the day's games across every
 * registry league (the NFL included), the leagues' stored tables, and the
 * trading on Mantua's own markets for those games. Database only; never a
 * feed call.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "../../db/client.ts";
import { events, leagues, teams } from "../../db/schema/index.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { loadDiscoverAggregates } from "../sports/market-discover-db.ts";
import { pickFeatured, type FeaturedCandidate, type FeaturedMatchup } from "./featured.ts";
import { LEAGUE_REGISTRY } from "./registry.ts";
import type { LeagueStandings } from "./standings.ts";
import { readStandings } from "./standings-store.ts";
import { readMarketOutcomes } from "./slate-prices.ts";

export async function readFeaturedCandidates(
  db: DB,
  fromMs: number,
  toMs: number,
): Promise<FeaturedCandidate[]> {
  const homeTeams = alias(teams, "home_teams");
  const awayTeams = alias(teams, "away_teams");
  return db
    .select({
      leagueId: leagues.slug,
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      status: events.status,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
      homeAbbreviation: homeTeams.abbreviation,
      awayAbbreviation: awayTeams.abbreviation,
      homeLogo: homeTeams.logoUrl,
      awayLogo: awayTeams.logoUrl,
      homeRank: events.homeRank,
      awayRank: events.awayRank,
      broadcast: events.broadcast,
      eventNote: events.eventNote,
      neutralSite: events.neutralSite,
      venueName: events.venueName,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
      liveDetail: events.liveDetail,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .leftJoin(homeTeams, eq(homeTeams.id, events.homeTeamId))
    .leftJoin(awayTeams, eq(awayTeams.id, events.awayTeamId))
    .where(
      and(
        inArray(
          leagues.slug,
          LEAGUE_REGISTRY.map((l) => l.leagueId),
        ),
        inArray(events.status, ["scheduled", "in_progress"]),
        sql`${events.startsAt} >= ${new Date(fromMs)}`,
        sql`${events.startsAt} < ${new Date(toMs)}`,
      ),
    )
    .orderBy(asc(events.startsAt));
}

/** The day's Featured Matchup, or null when there is no game to feature. */
export async function readFeatured(
  db: DB,
  fromMs: number,
  toMs: number,
  now: number,
): Promise<FeaturedMatchup | null> {
  const candidates = await readFeaturedCandidates(db, fromMs, toMs);
  if (candidates.length === 0) return null;
  const leagueIds = [...new Set(candidates.map((c) => c.leagueId))];
  const tables = await Promise.all(leagueIds.map((id) => readStandings(db, id)));
  const standings = new Map<string, LeagueStandings>();
  for (const t of tables) if (t) standings.set(t.leagueId, t);
  // The NFL's games have markets by league; another league's game has them
  // once its home and away markets are created (D-183), whatever the switch.
  const nfl = (c: FeaturedCandidate) =>
    LEAGUE_REGISTRY.find((l) => l.leagueId === c.leagueId)?.marketsEnabled === true;
  const outcomes = await readMarketOutcomes(
    db,
    candidates.filter((c) => !nfl(c)).map((c) => c.providerEventId),
    ARC_CHAIN_ID,
  );
  const marked = candidates.map((c) => {
    const o = outcomes.get(c.providerEventId);
    return o?.includes(0) && o.includes(1) ? { ...c, hasMarket: true } : c;
  });
  // Only games with markets can have trading on them.
  const withMarkets = marked
    .filter((c) => nfl(c) || c.hasMarket === true)
    .map((c) => c.providerEventId);
  const trading = await loadDiscoverAggregates(db, withMarkets, now);
  return pickFeatured(marked, standings, trading, fromMs);
}
