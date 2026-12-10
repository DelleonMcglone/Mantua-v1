/**
 * Task 115 — the one database read behind the season analyses.
 *
 * Fetches a season's stored NFL rows: events (any status, for the games
 * left and twin ids), the recorded sportsbook lines and the scoring plays
 * of the finished ones, the standings rows and the scored forecast ledger.
 * One provider's play log per game (two providers number plays apart).
 * `cachedSeasonRows` reuses one read per instance for ten minutes.
 */
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { marketObservations } from "../../db/schema/market-observations.ts";
import { events, leagues, teams } from "../../db/schema/markets.ts";
import { gamePlays, teamRecords } from "../../db/schema/sports-stats.ts";
import { readScoredRecords } from "../forecast/calibration-read.ts";
import type { ScoringPlayInput } from "./game-parts.ts";
import type { SeasonRows } from "./season-analysis.ts";
import { makeSeasonCache } from "./season-cache.ts";

/** How long one read of a season is reused. */
export const SEASON_ROWS_TTL_MS = 10 * 60_000;

/** The season's window: March 1 to the next March 1, UTC (seasonYearOf). */
export const seasonWindow = (season: number) => ({
  from: new Date(Date.UTC(season, 2, 1)),
  to: new Date(Date.UTC(season + 1, 2, 1)),
});

/**
 * Keeps the play log of the provider with the most scoring plays per game.
 * @param plays scoring plays of many games and providers
 * @returns per event id, one provider's plays
 */
export function oneProviderPerGame(
  plays: readonly (ScoringPlayInput & { eventId: string; provider: string })[],
): Map<string, ScoringPlayInput[]> {
  const byGame = new Map<string, Map<string, ScoringPlayInput[]>>();
  for (const { eventId, provider, ...p } of plays) {
    const game = byGame.get(eventId) ?? new Map<string, ScoringPlayInput[]>();
    game.set(provider, [...(game.get(provider) ?? []), p]);
    byGame.set(eventId, game);
  }
  const out = new Map<string, ScoringPlayInput[]>();
  for (const [eventId, logs] of byGame) {
    const best = [...logs.values()].sort((a, b) => b.length - a.length)[0];
    out.set(eventId, best);
  }
  return out;
}

/**
 * @param db the drizzle client
 * @param season the season year
 */
export async function readSeasonRows(db: DB, season: number): Promise<SeasonRows> {
  const w = seasonWindow(season);
  const nfl = (
    await db.select({ id: leagues.id }).from(leagues).where(eq(leagues.slug, "nfl")).limit(1)
  ).at(0);
  if (!nfl) return { events: [], lines: {}, scoringPlays: {}, standings: [], ledger: [] };
  const rows = await db
    .select()
    .from(events)
    .where(
      and(eq(events.leagueId, nfl.id), gte(events.startsAt, w.from), lt(events.startsAt, w.to)),
    );
  const finals = rows.filter((e) => e.status === "final");
  const ids = finals.map((e) => e.providerEventId);
  const [obs, plays, standings, ledger] = await Promise.all([
    ids.length
      ? db
          .select({
            providerEventId: marketObservations.providerEventId,
            observedAt: marketObservations.observedAt,
            homeImpliedBps: marketObservations.homeImpliedBps,
            spread: marketObservations.spread,
          })
          .from(marketObservations)
          .where(inArray(marketObservations.providerEventId, ids))
      : Promise.resolve([]),
    finals.length
      ? db
          .select({
            eventId: gamePlays.eventId,
            provider: gamePlays.provider,
            sequence: gamePlays.sequence,
            period: gamePlays.period,
            homeScore: gamePlays.homeScore,
            awayScore: gamePlays.awayScore,
          })
          .from(gamePlays)
          .where(
            and(
              inArray(
                gamePlays.eventId,
                finals.map((e) => e.id),
              ),
              eq(gamePlays.scoringPlay, true),
            ),
          )
      : Promise.resolve([]),
    db
      .select({ r: teamRecords, key: teams.key })
      .from(teamRecords)
      .innerJoin(teams, eq(teams.id, teamRecords.teamId))
      .where(eq(teamRecords.season, String(season))),
    readScoredRecords(db, { since: w.from, league: "nfl" }),
  ]);
  const lines: SeasonRows["lines"] = {};
  for (const o of obs) (lines[o.providerEventId] ??= []).push(o);
  const byEvent = oneProviderPerGame(plays);
  const scoringPlays: SeasonRows["scoringPlays"] = {};
  for (const e of finals) {
    const p = byEvent.get(e.id);
    if (p) scoringPlays[e.providerEventId] = p;
  }
  return {
    events: rows,
    lines,
    scoringPlays,
    standings: standings.map(({ r, key }) => ({ ...r, teamKey: key })),
    ledger,
  };
}

/** `readSeasonRows`, reused for ten minutes per instance (season-cache.ts). */
export function cachedSeasonRows(db: DB): (season: number) => Promise<SeasonRows> {
  return makeSeasonCache((season) => readSeasonRows(db, season), SEASON_ROWS_TTL_MS);
}
