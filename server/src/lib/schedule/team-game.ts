/**
 * D-183 — a team's live or next game in a schedule league, found by name.
 *
 * "Paper trade Liverpool with $20" names a team, not a game. The NFL has
 * its own lookup (agent-sports-tools.ts `getGame`, over the NFL catalog);
 * this is the same question for every other league, asked of the stored
 * games. A name that fits teams in more than one league, or more than one
 * team in a league, is ambiguous: the caller says so and never guesses.
 */
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { events, leagues } from "../../db/schema/index.ts";
import { registryLeague, SCHEDULE_COVERAGE } from "./registry.ts";

export interface ScheduleGameRow {
  providerEventId: string;
  league: string;
  homeTeam: string;
  awayTeam: string;
  status: string;
  /** ms epoch */
  startsAt: number;
}

export type ScheduleTeamGame =
  | {
      status: "ok";
      providerEventId: string;
      league: string;
      teamSide: "home" | "away";
      team: string;
      /** True for a soccer game, which has a Draw market. */
      threeWay: boolean;
    }
  | { status: "not_found" }
  | { status: "ambiguous"; teams: { team: string; league: string }[] };

/** How far back a game still counts as live (a stale in-progress row is not). */
export const LIVE_WINDOW_MS = 8 * 3_600_000;
/** How far ahead the next game is looked for. */
export const AHEAD_MS = 21 * 86_400_000;

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "liverpool" fits "Liverpool"; "man city" fits "Manchester City" only by
 *  its own words, so a query must be a run of whole words of the name. */
export function nameFits(name: string, query: string): boolean {
  const n = ` ${normalize(name)} `;
  const q = normalize(query);
  return q.length >= 3 && n.includes(` ${q} `);
}

const leagueName = (league: string): string => registryLeague(league)?.displayName ?? league;

/** Pure: the team's live game, else its next one, among the rows. */
export function pickScheduleGame(
  rows: readonly ScheduleGameRow[],
  query: string,
  nowMs: number,
): ScheduleTeamGame {
  const fits: { row: ScheduleGameRow; side: "home" | "away"; team: string }[] = [];
  for (const row of rows) {
    if (nameFits(row.homeTeam, query)) fits.push({ row, side: "home", team: row.homeTeam });
    else if (nameFits(row.awayTeam, query)) fits.push({ row, side: "away", team: row.awayTeam });
  }
  const teams = new Map<string, { team: string; league: string }>();
  for (const f of fits)
    teams.set(`${f.row.league}|${f.team}`, { team: f.team, league: f.row.league });
  if (teams.size === 0) return { status: "not_found" };
  if (teams.size > 1) {
    return {
      status: "ambiguous",
      teams: [...teams.values()].map((t) => ({ team: t.team, league: leagueName(t.league) })),
    };
  }
  const live = fits.filter(
    (f) => f.row.status === "in_progress" && f.row.startsAt >= nowMs - LIVE_WINDOW_MS,
  );
  const next = fits
    .filter((f) => f.row.status === "scheduled" && f.row.startsAt >= nowMs)
    .sort((a, b) => a.row.startsAt - b.row.startsAt);
  const chosen = live.at(0) ?? next.at(0);
  if (!chosen) return { status: "not_found" };
  return {
    status: "ok",
    providerEventId: chosen.row.providerEventId,
    league: chosen.row.league,
    teamSide: chosen.side,
    team: chosen.team,
    threeWay: registryLeague(chosen.row.league)?.sportId === "soccer",
  };
}

/** The stored schedule games in play or still to come, optionally one league's. */
export async function readScheduleGames(
  db: DB,
  nowMs: number,
  league?: string,
): Promise<ScheduleGameRow[]> {
  const rows = await db
    .select({
      providerEventId: events.providerEventId,
      league: leagues.slug,
      homeTeam: events.homeTeam,
      awayTeam: events.awayTeam,
      status: events.status,
      startsAt: events.startsAt,
    })
    .from(events)
    .innerJoin(leagues, eq(leagues.id, events.leagueId))
    .where(
      and(
        eq(leagues.coverage, SCHEDULE_COVERAGE),
        ...(league ? [eq(leagues.slug, league)] : []),
        inArray(events.status, ["scheduled", "in_progress"]),
        gte(events.startsAt, new Date(nowMs - LIVE_WINDOW_MS)),
        lte(events.startsAt, new Date(nowMs + AHEAD_MS)),
      ),
    )
    .orderBy(asc(events.startsAt));
  return rows.map((r) => ({ ...r, startsAt: r.startsAt.getTime() }));
}

/** The lookup paper trading uses for a team outside the NFL. */
export async function findScheduleTeamGame(
  db: DB,
  team: string,
  nowMs: number,
  league?: string,
): Promise<ScheduleTeamGame> {
  return pickScheduleGame(await readScheduleGames(db, nowMs, league), team, nowMs);
}
