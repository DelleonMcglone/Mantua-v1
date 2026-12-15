/**
 * D-183 — the comparison page's reads of the stored schedule: games in
 * play or still to be played in the schedule leagues, as the rows the
 * aggregator matches. Read-only.
 */
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/index.ts";
import { SCHEDULE_COVERAGE } from "../schedule/registry.ts";
import type { ScheduleGameRow } from "./schedule.ts";

/** A game this long past its start is still searched: it may be in play. */
const LIVE_SINCE_MS = 8 * 3_600_000;
const AHEAD_MS = 21 * 86_400_000;
const LIMIT = 2000;

const columns = {
  id: events.id,
  leagueId: events.leagueId,
  league: leagues.slug,
  providerEventId: events.providerEventId,
  homeTeam: events.homeTeam,
  awayTeam: events.awayTeam,
  homeTeamKey: events.homeTeamKey,
  awayTeamKey: events.awayTeamKey,
  homeTeamId: events.homeTeamId,
  awayTeamId: events.awayTeamId,
  startsAt: events.startsAt,
  status: events.status,
  homeScore: events.homeScore,
  awayScore: events.awayScore,
  lineHomeBps: events.lineHomeBps,
  lineDrawBps: events.lineDrawBps,
};

interface Selected {
  id: string;
  leagueId: string;
  league: string;
  providerEventId: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  startsAt: Date;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  lineHomeBps: number | null;
  lineDrawBps: number | null;
}

const toRow = (r: Selected): ScheduleGameRow => ({
  id: r.id,
  leagueId: r.leagueId,
  league: r.league,
  providerEventId: r.providerEventId,
  homeTeam: r.homeTeam,
  awayTeam: r.awayTeam,
  homeTeamKey: r.homeTeamKey,
  awayTeamKey: r.awayTeamKey,
  homeTeamId: r.homeTeamId,
  awayTeamId: r.awayTeamId,
  startsAt: r.startsAt,
  status: r.status,
  homeScore: r.homeScore,
  awayScore: r.awayScore,
  // The stored sportsbook line, only while the game is still to be played:
  // the side the page opens on is its favourite.
  homeWinProbabilityBps: r.status === "scheduled" ? r.lineHomeBps : null,
  lineDrawBps: r.status === "scheduled" ? r.lineDrawBps : null,
});

export async function readScheduleGames(
  db: DB,
  nowMs: number,
  league?: string,
): Promise<ScheduleGameRow[]> {
  const rows = await db
    .select(columns)
    .from(events)
    .innerJoin(leagues, eq(leagues.id, events.leagueId))
    .where(
      and(
        eq(leagues.coverage, SCHEDULE_COVERAGE),
        league === undefined ? undefined : eq(leagues.slug, league),
        inArray(events.status, ["scheduled", "in_progress"]),
        gte(events.startsAt, new Date(nowMs - LIVE_SINCE_MS)),
        lte(events.startsAt, new Date(nowMs + AHEAD_MS)),
      ),
    )
    .orderBy(asc(events.startsAt))
    .limit(LIMIT);
  return rows.map(toRow);
}

export async function readScheduleGame(
  db: DB,
  providerEventId: string,
  league: string,
): Promise<ScheduleGameRow | null> {
  const rows = await db
    .select(columns)
    .from(events)
    .innerJoin(leagues, eq(leagues.id, events.leagueId))
    .where(
      and(
        eq(leagues.coverage, SCHEDULE_COVERAGE),
        eq(leagues.slug, league),
        eq(events.providerEventId, providerEventId),
      ),
    )
    .limit(1);
  const r = rows.at(0);
  return r ? toRow(r) : null;
}
