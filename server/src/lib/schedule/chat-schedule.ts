/**
 * A schedule league's stored games for the home-page chat's
 * `get_league_schedule` tool: when teams play, a team's results, a day's
 * games, and whether the league is in season. Database only; no feed call.
 *
 * Facts and odds (owner, 2026-12-15; was facts only since 2026-12-14). A
 * game still to be played carries the sportsbook's line when one is
 * stored, the book's view with the vig removed. No Mantua probability,
 * forecast or pick leaves here: no model is approved for these leagues
 * (any that is built runs in shadow, D-163), and `note` says so, so the
 * model has the reason in front of it. The NFL is refused: it has its own
 * tools.
 *
 * Times are Eastern, like `get_nfl_schedule`: `from` and `to` are Eastern
 * calendar days and every game carries `startEastern`, so the model never
 * converts UTC itself.
 */
import type { DB } from "../../db/client.ts";
import { easternDate, easternKickoffLabel } from "../sports/kickoff-context.ts";
import { sanitizeProviderString } from "../sports/public-slate.ts";
import { publicLeague } from "./leagues-read.ts";
import { readStandings } from "./standings-store.ts";
import type { LeagueStandings, StandingsGroup } from "./standings.ts";
import { SCHEDULE_LEAGUES, isScheduleLeagueId, registryLeague } from "./registry.ts";
import { referenceLine, scheduleChangeNote } from "./slate-read.ts";
import {
  CHANGE_NOTE_WINDOW_MS,
  readGameWindows,
  readLeagueSeasons,
  readRecentChanges,
  readScheduleSlate,
  type RecentChange,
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
  "Facts and odds. Mantua has no forecast model on show for this league: do not give Mantua's own probability, a pick, a lean or an edge for these games. A game's bookLine is the sportsbook's moneyline with the vig removed: quote it as that book's odds, never as Mantua's view. A Mantua market price for a game comes only from get_sports_slate.";

export interface ChatScheduleGame {
  /** "Sat 2026-12-19 15:00 EST": the day, date and time to quote. For a
   *  game whose time is not announced: "Sat 2027-02-20, time not announced". */
  startEastern: string;
  home: string;
  away: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  /** College only: a side's national ranking for this game, 1 to 25.
   *  Absent when the side is unranked. A fact, not a forecast. */
  homeRank?: number;
  awayRank?: number;
  /** The event the game belongs to, when it has one: a bowl, a playoff
   *  round, a cup stage ("Rose Bowl Game", "NBA Cup - Semifinals"). */
  event?: string;
  /** The national networks showing a game that is not over, in the United
   *  States ("ESPN, ABC"). A listing, never a link. */
  shownOn?: string;
  /** True when the game is at a neutral site, so "home" is only the side
   *  the feed lists as home. */
  neutralSite?: boolean;
  /** Where a neutral-site game is played, when the feed names the place. */
  venue?: string;
  /** For a game still to be played whose start moved in the last 30 days:
   *  the start it had before, in the same form as startEastern. */
  previousStartEastern?: string;
  /** True for a game still to be played that was postponed and is back on
   *  at its original time. */
  backOn?: boolean;
  /** For a game being played: where it stands, in the feed's short words
   *  ("End of 2nd", "Top 7th"), as of the last live pass. */
  liveDetail?: string;
  /** For a finished game that went past regular time: how it ended, in
   *  the feed's short words ("Final/OT", "Final/SO", "AET"). */
  finalDetail?: string;
  /** For a finished tie settled by a penalty shootout: each side's
   *  shootout score; the higher one went through. Both or neither. */
  homeShootout?: number;
  awayShootout?: number;
  /** For a game still to be played: the sportsbook's moneyline with the
   *  vig removed, as percentages, and the book that posted it. The book's
   *  odds, never a Mantua forecast. `draw` only where a game can end level. */
  bookLine?: { home: number; away: number; draw?: number; book: string | null };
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
  /** The conference tables the games were cut to, when one was asked for. */
  conferences?: string[];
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

/** A stored ranking when it is a real one (1 to 25). */
const rank = (v: number | null | undefined): number | undefined =>
  typeof v === "number" && v >= 1 && v <= 25 ? v : undefined;

const ranked = <K extends "homeRank" | "awayRank">(
  key: K,
  v: number | null | undefined,
): Partial<Record<K, number>> => {
  const value = rank(v);
  return value === undefined ? {} : ({ [key]: value } as Record<K, number>);
};

/** Fewer conference tables than this and a league has no conferences to
 *  ask for (the NBA's two are not what a college conference is). */
const CONFERENCE_MIN_TABLES = 4;

/** A table's initials: "acc" for the Atlantic Coast Conference. */
const tableInitials = (name: string): string =>
  name
    .split(/[^A-Za-z0-9]+/)
    .map((w) => w.charAt(0))
    .join("")
    .toLowerCase();

/** What people call a table when neither its name nor its initials say it. */
const TABLE_SHORT: Readonly<Record<string, string>> = { sec: "southeastern" };

/**
 * Whether a standings table is the one asked for: its name contains the
 * words, or its initials are the words ("ACC", "MAC"), or the words are a
 * known short name ("SEC").
 */
export function tableMatches(name: string, query: string): boolean {
  const typed = norm(query);
  const q = TABLE_SHORT[typed] ?? typed;
  return q !== "" && (norm(name).includes(q) || tableInitials(name) === q);
}

/** A league's conference table names: empty when it has no conferences. */
export function conferenceNames(standings: LeagueStandings | null): string[] {
  const tables = (standings?.groups ?? []).filter((g) => g.kind !== "ranking");
  return tables.length < CONFERENCE_MIN_TABLES ? [] : tables.map((g) => g.name);
}

/**
 * The teams of the conference tables that `query` names (`tableMatches`),
 * by normalized full name, with the tables' names.
 * Null when the league has no conferences or none matches; the poll is
 * never a conference.
 */
export function conferenceTeams(
  standings: LeagueStandings | null,
  query: string,
): { conferences: string[]; teams: Set<string> } | null {
  const tables = (standings?.groups ?? []).filter((g) => g.kind !== "ranking");
  if (tables.length < CONFERENCE_MIN_TABLES) return null;
  const found = tables.filter((g) => tableMatches(g.name, query));
  if (found.length === 0) return null;
  return {
    conferences: found.map((g) => g.name),
    teams: new Set(found.flatMap((g) => g.rows.map((r) => norm(r.team)))),
  };
}

/** The rows inside the Eastern window that match the team, as the tool's
 *  games. `rankedOnly` keeps the games with a ranked side (college);
 *  `inConference` keeps the games with a side among those teams. */
/** The stored sportsbook line, for a game still to be played. */
function chatBookLine(r: ScheduleSlateRow): Pick<ChatScheduleGame, "bookLine"> {
  if (r.status !== "scheduled" || typeof r.lineHomeBps !== "number") return {};
  const { referenceLine: line } = referenceLine(r);
  if (!line) return {};
  const pct = (bps: number) => Math.round(bps / 100);
  return {
    bookLine: {
      home: pct(line.homeBps),
      away: pct(line.awayBps),
      ...(typeof line.drawBps === "number" ? { draw: pct(line.drawBps) } : {}),
      book: line.book,
    },
  };
}

export function chatGames(
  rows: readonly ScheduleSlateRow[],
  window: { from: string; to: string },
  team: string,
  opponent: string,
  rankedOnly = false,
  inConference?: ReadonlySet<string>,
  changes: readonly RecentChange[] = [],
): { games: ChatScheduleGame[]; truncated: boolean } {
  const byGame = new Map<string, RecentChange[]>();
  for (const c of changes) {
    const list = byGame.get(c.providerEventId);
    if (list) list.push(c);
    else byGame.set(c.providerEventId, [c]);
  }
  const moved = (
    r: ScheduleSlateRow,
  ): Pick<ChatScheduleGame, "previousStartEastern" | "backOn"> => {
    const note = scheduleChangeNote(
      r.status,
      r.startsAt.getTime(),
      byGame.get(r.providerEventId) ?? [],
    );
    if (!note) return {};
    return note.previousStartsAt === undefined
      ? { backOn: true }
      : { previousStartEastern: easternKickoffLabel(new Date(note.previousStartsAt * 1000)) };
  };
  const matched = rows.filter((r) => {
    const day = easternDate(r.startsAt);
    return (
      day >= window.from &&
      day <= window.to &&
      chatTeamMatches(r, team) &&
      chatTeamMatches(r, opponent) &&
      (!rankedOnly || rank(r.homeRank) !== undefined || rank(r.awayRank) !== undefined) &&
      (!inConference || inConference.has(norm(r.homeTeam)) || inConference.has(norm(r.awayTeam)))
    );
  });
  return {
    truncated: matched.length > CHAT_SCHEDULE_MAX_GAMES,
    games: matched.slice(0, CHAT_SCHEDULE_MAX_GAMES).map((r) => ({
      startEastern:
        r.timeTbd === true && r.status === "scheduled"
          ? `${easternKickoffLabel(r.startsAt).split(" ").slice(0, 2).join(" ")}, time not announced`
          : easternKickoffLabel(r.startsAt),
      home: sanitizeProviderString(r.homeTeam),
      away: sanitizeProviderString(r.awayTeam),
      status: r.status,
      // The feed reports 0-0 before a game starts; a score only means
      // something once the game is under way or over.
      homeScore: scored(r.status) ? r.homeScore : null,
      awayScore: scored(r.status) ? r.awayScore : null,
      ...(r.eventNote ? { event: sanitizeProviderString(r.eventNote).slice(0, 96) } : {}),
      ...moved(r),
      ...(r.status === "in_progress" && r.liveDetail
        ? { liveDetail: sanitizeProviderString(r.liveDetail).slice(0, 32) }
        : {}),
      ...(r.status === "final" && r.finalDetail
        ? { finalDetail: sanitizeProviderString(r.finalDetail).slice(0, 16) }
        : {}),
      ...(r.status === "final" &&
      typeof r.homeShootout === "number" &&
      typeof r.awayShootout === "number"
        ? { homeShootout: r.homeShootout, awayShootout: r.awayShootout }
        : {}),
      ...(r.neutralSite === true ? { neutralSite: true } : {}),
      ...(r.neutralSite === true && r.venueName
        ? { venue: sanitizeProviderString(r.venueName).slice(0, 64) }
        : {}),
      ...(r.broadcast && r.status !== "final"
        ? { shownOn: sanitizeProviderString(r.broadcast).slice(0, 64) }
        : {}),
      ...ranked("homeRank", r.homeRank),
      ...ranked("awayRank", r.awayRank),
      ...chatBookLine(r),
    })),
  };
}

/** The tool: a schedule league's stored games and its season state. */
export async function readLeagueScheduleForChat(
  db: DB,
  input: Record<string, unknown>,
  now: Date = new Date(),
): Promise<
  ChatSchedule | { error: string; leagues?: readonly string[]; conferences?: readonly string[] }
> {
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
  const asked = typeof input["conference"] === "string" ? input["conference"].trim() : "";
  const standings = asked === "" ? null : await readStandings(db, league.leagueId);
  const conference = asked === "" ? null : conferenceTeams(standings, asked);
  if (asked !== "" && !conference) {
    const names = conferenceNames(standings);
    return {
      error:
        names.length === 0
          ? `${league.displayName} has no conference tables stored, so its games cannot be cut to a conference.`
          : `No conference of ${league.displayName} matches "${sanitizeProviderString(asked).slice(0, 48)}". Pass one of the listed names.`,
      ...(names.length > 0 ? { conferences: names } : {}),
    };
  }
  const team = typeof input["team"] === "string" ? input["team"] : "";
  const opponent = typeof input["opponent"] === "string" ? input["opponent"] : "";
  // A day either side of the Eastern window, in UTC, then cut to it exactly.
  const [read, changes, seasons, windows] = await Promise.all([
    readScheduleSlate(
      db,
      league,
      Date.parse(`${window.from}T00:00:00Z`) - DAY_MS,
      Date.parse(`${window.to}T00:00:00Z`) + 2 * DAY_MS,
    ),
    // The same change log and window the games page reads for its notes.
    readRecentChanges(db, league, now.getTime() - CHANGE_NOTE_WINDOW_MS),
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
    ...(conference ? { conferences: conference.conferences } : {}),
    ...chatGames(
      read.events,
      window,
      team,
      opponent,
      input["ranked"] === true,
      conference?.teams,
      changes,
    ),
    note: CHAT_SCHEDULE_NOTE,
  };
}

/** The most teams one standings answer carries. */
export const CHAT_STANDINGS_MAX_ROWS = 40;

export interface ChatStandings {
  league: string;
  leagueName: string;
  season: string;
  /** "Sun 2026-12-13 05:15 EST": when the table was last read from the feed. */
  updatedEastern: string;
  /** Every table the league has, by name. */
  groupNames: string[];
  /** The tables asked for. A league with many and none named gives its
   *  national poll when it has one (kind "ranking"), otherwise none. */
  groups: StandingsGroup[];
  truncated: boolean;
  note: string;
}

/**
 * The tool: a schedule league's stored standings. A league with a few
 * tables returns them all; one with many (college) returns its national
 * poll and the names, and needs `group` or `team` for a conference, so one
 * answer stays small. With `team`, a poll gives only that team's line, so
 * the team's conference table still fits under the cap.
 */
export async function readLeagueStandingsForChat(
  db: DB,
  input: Record<string, unknown>,
  read: (db: DB, leagueId: string) => Promise<LeagueStandings | null> = readStandings,
): Promise<ChatStandings | { error: string; leagues?: readonly string[] }> {
  const id = input["league"];
  const league = isScheduleLeagueId(id) ? registryLeague(id) : undefined;
  if (!league || league.fetch === "none") {
    return {
      error:
        id === "nfl"
          ? "The NFL has its own tool: use get_standings."
          : "Unknown league. Pass one of the listed league ids.",
      leagues: CHAT_SCHEDULE_LEAGUES,
    };
  }
  const stored = await read(db, league.leagueId);
  if (!stored) return { error: `No standings are stored for ${league.displayName} yet.` };
  const asked = typeof input["group"] === "string" ? input["group"] : "";
  const group = norm(asked);
  const team = typeof input["team"] === "string" ? norm(input["team"]) : "";
  const isTeam = (r: StandingsGroup["rows"][number]): boolean =>
    norm(r.team).includes(team) || norm(r.abbreviation) === team;
  const teamIn = (g: StandingsGroup): boolean => g.rows.some(isTeam);
  let groups = stored.groups;
  if (group !== "") groups = groups.filter((g) => tableMatches(g.name, asked));
  if (team !== "") {
    // The team's own line in a poll; the whole of its conference table.
    groups = groups
      .filter(teamIn)
      .map((g) => (g.kind === "ranking" ? { ...g, rows: g.rows.filter(isTeam) } : g));
  }
  // Many tables and nothing to narrow by: the national poll when there is
  // one, and the names for the rest.
  if (group === "" && team === "" && groups.length > 3) {
    groups = groups.filter((g) => g.kind === "ranking");
  }
  let left = CHAT_STANDINGS_MAX_ROWS;
  const cut = groups.map((g) => {
    const rows = g.rows.slice(0, Math.max(left, 0));
    left -= rows.length;
    return { name: g.name, rows, ...(g.kind ? { kind: g.kind } : {}) };
  });
  return {
    league: league.leagueId,
    leagueName: league.displayName,
    season: stored.season,
    updatedEastern: easternKickoffLabel(new Date(stored.fetchedAt)),
    groupNames: stored.groups.map((g) => g.name),
    groups: cut.filter((g) => g.rows.length > 0),
    truncated:
      cut.reduce((n, g) => n + g.rows.length, 0) < groups.reduce((n, g) => n + g.rows.length, 0),
    note: CHAT_SCHEDULE_NOTE,
  };
}
