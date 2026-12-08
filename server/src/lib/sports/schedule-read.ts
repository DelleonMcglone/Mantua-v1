/**
 * Reading the season schedule back out of the canonical events table, for
 * the analyst's `get_nfl_schedule` tool. Free, read-only, no provider call.
 *
 * Dates are Eastern, as the NFL's are: `from` and `to` are Eastern calendar
 * days, and every game carries `kickoffEastern` ("Mon 2026-12-07 20:15 EST")
 * so the model never converts UTC itself. A Monday-night game kicks off
 * after midnight UTC: filtered by UTC day, a search for Monday missed it,
 * and the analyst once called that game "Sunday night" (2026-12-08).
 */
import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/index.ts";
import { easternDate, easternKickoffLabel } from "./kickoff-context.ts";

export interface ScheduleGame {
  /** The id get_play_by_play and get_live_game_state take. */
  providerEventId: string;
  startsAt: string;
  /** "Mon 2026-12-07 20:15 EST": the day, date and time to quote. */
  kickoffEastern: string;
  away: string;
  home: string;
  status: string;
  awayScore: number | null;
  homeScore: number | null;
}

/** The season a date falls in runs 1 August to the end of the next February. */
export function seasonWindow(now: Date): { from: Date; to: Date } {
  const year = now.getUTCMonth() < 2 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  return { from: new Date(Date.UTC(year, 7, 1)), to: new Date(Date.UTC(year + 1, 2, 1)) };
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** "browns", "Cleveland", "CLE" and "nfl:CLE" all match the Cleveland Browns. */
export function teamMatches(
  game: {
    homeTeam: string;
    awayTeam: string;
    homeTeamKey: string | null;
    awayTeamKey: string | null;
  },
  query: string,
): boolean {
  const q = norm(query);
  if (!q) return true;
  const names = [norm(game.homeTeam), norm(game.awayTeam)];
  const keys = [norm(game.homeTeamKey), norm(game.awayTeamKey)].map((k) => k.replace(/^nfl/, ""));
  return (
    names.some((n) => n.includes(q)) || keys.some((k) => k !== "" && k === q.replace(/^nfl/, ""))
  );
}

export function hasScore(status: string): boolean {
  return status === "final" || status === "in_progress";
}

function parseDay(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  return Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) ? null : raw;
}

const DAY_MS = 86_400_000;

export interface ScheduleRow {
  providerEventId: string;
  startsAt: Date;
  homeTeam: string;
  awayTeam: string;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
}

/**
 * The Eastern days asked for, and the UTC window that safely contains them.
 * @param input from/to as YYYY-MM-DD Eastern days; absent = the season
 * @param now today
 */
export function scheduleWindow(input: { from?: unknown; to?: unknown }, now: Date) {
  const season = seasonWindow(now);
  const from = parseDay(input.from) ?? easternDate(season.from);
  const to = parseDay(input.to) ?? easternDate(new Date(season.to.getTime() - 1));
  // An Eastern day starts 4–5 h after midnight UTC and ends 4–5 h after the
  // next one: a day either side covers it, and the rows are then filtered
  // by their Eastern date.
  return {
    from,
    to,
    utcFrom: new Date(Date.parse(`${from}T00:00:00Z`) - DAY_MS),
    utcTo: new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS),
  };
}

/**
 * Schedule rows as the tool returns them: inside the Eastern days, matching
 * the team and opponent, with the Eastern kickoff label.
 * @param rows events in kickoff order
 * @param input team, opponent, from, to
 * @param window from `scheduleWindow`
 */
export function scheduleGames(
  rows: readonly ScheduleRow[],
  input: { team?: unknown; opponent?: unknown },
  window: { from: string; to: string },
): ScheduleGame[] {
  const team = typeof input.team === "string" ? input.team : "";
  const opponent = typeof input.opponent === "string" ? input.opponent : "";
  return rows
    .filter((r) => {
      const day = easternDate(r.startsAt);
      return day >= window.from && day <= window.to;
    })
    .filter((r) => teamMatches(r, team) && teamMatches(r, opponent))
    .map((r) => ({
      providerEventId: r.providerEventId,
      startsAt: r.startsAt.toISOString(),
      kickoffEastern: easternKickoffLabel(r.startsAt),
      away: r.awayTeam,
      home: r.homeTeam,
      status: r.status,
      // The feed reports 0–0 for a game that has not kicked off; a score
      // only means something once the game is under way or over.
      awayScore: hasScore(r.status) ? r.awayScore : null,
      homeScore: hasScore(r.status) ? r.homeScore : null,
    }));
}

export async function readSchedule(
  db: DB,
  input: { team?: unknown; opponent?: unknown; from?: unknown; to?: unknown },
  now: Date = new Date(),
): Promise<{ games: ScheduleGame[]; from: string; to: string; note?: string }> {
  const w = scheduleWindow(input, now);
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      startsAt: events.startsAt,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
      homeTeamKey: events.homeTeamKey,
      awayTeamKey: events.awayTeamKey,
      status: events.status,
      homeScore: events.homeScore,
      awayScore: events.awayScore,
    })
    .from(events)
    .innerJoin(leagues, eq(events.leagueId, leagues.id))
    .where(
      and(eq(leagues.slug, "nfl"), gte(events.startsAt, w.utcFrom), lte(events.startsAt, w.utcTo)),
    )
    .orderBy(asc(events.startsAt))
    .limit(400);
  const games = scheduleGames(rows, input, w);
  return {
    games,
    from: w.from,
    to: w.to,
    ...(games.length === 0 ? { note: "No games match in this window." } : {}),
  };
}
