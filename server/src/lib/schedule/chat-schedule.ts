/**
 * A schedule league's stored games for the home-page chat's
 * `get_league_schedule` tool: when teams play, a team's results, a day's
 * games, and whether the league is in season. Database only; no feed call.
 *
 * Facts only (owner's call, 2026-12-14). No probability, forecast, pick or
 * price leaves here, because no model is approved and no market is open
 * for any league but the NFL; the result says so in `note`, so the model
 * has the reason in front of it. The NFL is refused: it has its own tools.
 *
 * Times are Eastern, like `get_nfl_schedule`: `from` and `to` are Eastern
 * calendar days and every game carries `startEastern`, so the model never
 * converts UTC itself.
 */
import type { DB } from "../../db/client.ts";
import { easternDate, easternKickoffLabel } from "../sports/kickoff-context.ts";
import { sanitizeProviderString } from "../sports/public-slate.ts";
import { publicLeague } from "./leagues-read.ts";
import { SCHEDULE_LEAGUES, isScheduleLeagueId, registryLeague } from "./registry.ts";
import {
  readGameWindows,
  readLeagueSeasons,
  readScheduleSlate,
  type ScheduleSlateRow,
} from "./store.ts";

const DAY_MS = 86_400_000;
/** The most games one answer carries. */
export const CHAT_SCHEDULE_MAX_GAMES = 40;
/** The widest window one call reads. */
export const CHAT_SCHEDULE_MAX_DAYS = 120;

/** The league ids the tool accepts: every schedule league, never the NFL. */
export const CHAT_SCHEDULE_LEAGUES: readonly string[] = SCHEDULE_LEAGUES.filter(
  (l) => l.fetch !== "none",
).map((l) => l.leagueId);

export const CHAT_SCHEDULE_NOTE =
  "Facts only. Mantua has no market and no model for this league yet: do not give a probability, a pick, a lean or an edge for these games.";

export interface ChatScheduleGame {
  /** "Sat 2026-12-19 15:00 EST": the day, date and time to quote. */
  startEastern: string;
  home: string;
  away: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
}

export interface ChatSchedule {
  league: string;
  leagueName: string;
  /** ACTIVE, OFFSEASON, SEASON_BREAK and so on. */
  seasonStatus: string;
  /** The next game known, Eastern, or null. */
  nextGameEastern: string | null;
  /** Between seasons: the next season's opening, and whether the league
   *  itself has confirmed it. */
  nextSeasonStartEastern: string | null;
  nextSeasonDateConfirmed: boolean;
  from: string;
  to: string;
  games: ChatScheduleGame[];
  /** True when more games matched than are listed. */
  truncated: boolean;
  note: string;
}

const norm = (s: string | null | undefined): string =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** "celtics", "Boston", "BOS" and "atletico" all find their team. */
export function chatTeamMatches(row: ScheduleSlateRow, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  return (
    [row.homeTeam, row.awayTeam].some((n) => norm(n).includes(q)) ||
    [row.homeAbbreviation, row.awayAbbreviation].some((a) => norm(a) === q)
  );
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(raw: unknown): string | null {
  return typeof raw === "string" && DAY.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : null;
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The Eastern days a call covers. With no dates: a team's last month and
 * next month, or today and the two days after for a whole league. A
 * window wider than `CHAT_SCHEDULE_MAX_DAYS` is cut at its far end.
 */
export function chatWindow(
  input: { from?: unknown; to?: unknown; team?: unknown },
  now: Date,
): { from: string; to: string } {
  const today = easternDate(now);
  const hasTeam = typeof input.team === "string" && input.team.trim() !== "";
  const from = parseDay(input.from) ?? (hasTeam ? shiftDay(today, -30) : today);
  let to = parseDay(input.to) ?? shiftDay(parseDay(input.from) ?? today, hasTeam ? 30 : 2);
  if (to < from) to = from;
  const last = shiftDay(from, CHAT_SCHEDULE_MAX_DAYS);
  return { from, to: to > last ? last : to };
}

const scored = (status: string): boolean => status === "final" || status === "in_progress";

/** The rows inside the Eastern window that match the team, as the tool's games. */
export function chatGames(
  rows: readonly ScheduleSlateRow[],
  window: { from: string; to: string },
  team: string,
  opponent: string,
): { games: ChatScheduleGame[]; truncated: boolean } {
  const matched = rows.filter((r) => {
    const day = easternDate(r.startsAt);
    return (
      day >= window.from &&
      day <= window.to &&
      chatTeamMatches(r, team) &&
      chatTeamMatches(r, opponent)
    );
  });
  return {
    truncated: matched.length > CHAT_SCHEDULE_MAX_GAMES,
    games: matched.slice(0, CHAT_SCHEDULE_MAX_GAMES).map((r) => ({
      startEastern: easternKickoffLabel(r.startsAt),
      home: sanitizeProviderString(r.homeTeam),
      away: sanitizeProviderString(r.awayTeam),
      status: r.status,
      // The feed reports 0-0 before a game starts; a score only means
      // something once the game is under way or over.
      homeScore: scored(r.status) ? r.homeScore : null,
      awayScore: scored(r.status) ? r.awayScore : null,
    })),
  };
}

/** The tool: a schedule league's stored games and its season state. */
export async function readLeagueScheduleForChat(
  db: DB,
  input: Record<string, unknown>,
  now: Date = new Date(),
): Promise<ChatSchedule | { error: string; leagues: readonly string[] }> {
  const id = input["league"];
  const league = isScheduleLeagueId(id) ? registryLeague(id) : undefined;
  if (!league || league.fetch === "none") {
    return {
      error:
        id === "nfl"
          ? "The NFL has its own tools: use get_nfl_schedule and get_sports_slate."
          : "Unknown league. Pass one of the listed league ids.",
      leagues: CHAT_SCHEDULE_LEAGUES,
    };
  }
  const window = chatWindow(input, now);
  const team = typeof input["team"] === "string" ? input["team"] : "";
  const opponent = typeof input["opponent"] === "string" ? input["opponent"] : "";
  // A day either side of the Eastern window, in UTC, then cut to it exactly.
  const [read, seasons, windows] = await Promise.all([
    readScheduleSlate(
      db,
      league,
      Date.parse(`${window.from}T00:00:00Z`) - DAY_MS,
      Date.parse(`${window.to}T00:00:00Z`) + 2 * DAY_MS,
    ),
    readLeagueSeasons(db),
    readGameWindows(db, now.getTime()),
  ]);
  const state = publicLeague(
    league,
    seasons.get(league.leagueId),
    windows.get(league.leagueId),
    now.getTime(),
    false,
  );
  const eastern = (iso: string | null): string | null =>
    iso === null ? null : easternKickoffLabel(new Date(iso));
  return {
    league: league.leagueId,
    leagueName: league.displayName,
    seasonStatus: state.seasonStatus,
    nextGameEastern: eastern(state.nextGameAt),
    nextSeasonStartEastern: eastern(state.nextSeasonStartDate),
    nextSeasonDateConfirmed: state.dateConfirmed,
    from: window.from,
    to: window.to,
    ...chatGames(read.events, window, team, opponent),
    note: CHAT_SCHEDULE_NOTE,
  };
}
