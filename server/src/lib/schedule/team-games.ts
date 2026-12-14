/**
 * One team's stored games in a schedule league: its latest results and
 * its next games. This is what a row of the standings opens.
 *
 * Facts only, like the rest of the schedule pages: scores that happened
 * and dates that are set. Nothing here is a price, a forecast or a pick.
 *
 * Pure: the store (team-games-store.ts) reads the rows, this arranges
 * them.
 */
import { sanitizeProviderString } from "../sports/public-slate.ts";
import { resultFor, type FactsGame, type TeamResult } from "./game-facts.ts";
import { scheduleChangeNote } from "./slate-read.ts";
import type { RecentChange } from "./store.ts";

export const TEAM_RESULTS = 5;
export const TEAM_UPCOMING = 5;

/** A team as its `teams` row names it. */
export interface TeamRef {
  key: string;
  name: string;
  abbreviation: string | null;
}

export interface UpcomingGame {
  providerEventId: string;
  /** ISO 8601 UTC. */
  date: string;
  /** The opponent's full name. */
  opponent: string;
  /** True when the team is the home side. */
  home: boolean;
  status: "scheduled" | "in_progress" | "postponed";
  /** True when only the day is known: `date` is then midnight US Eastern
   *  of that day, not a start time. */
  timeTbd?: boolean;
  /** College: the opponent's national ranking for this game, 1 to 25.
   *  Absent when the opponent is unranked. A fact, not a forecast. */
  opponentRank?: number;
  /** The national networks showing the game in the United States ("ESPN,
   *  ABC"), when known and the game is not postponed. A listing, not a link. */
  shownOn?: string;
  /** True when the feed marks the game as played at a neutral site, so
   *  `home` is only the side the feed lists as home. */
  neutralSite?: boolean;
  /** Where a neutral-site game is played, when the feed names the place. */
  venue?: string;
  /** True when the game's start moved in the last 30 days, by the same
   *  rule as the games page's "Time changed" note. */
  timeChanged?: boolean;
  /** For a game being played: where it stands, in the feed's short words
   *  ("End of 2nd"), as of the last live pass. */
  liveDetail?: string;
}

/** A result with the game it is from, so the page can open that game. */
export type TeamGameResult = TeamResult & { providerEventId: string };

export interface TeamGames {
  league: string;
  team: string;
  abbreviation: string | null;
  /** Most recent first. */
  results: TeamGameResult[];
  /** Soonest first; a game being played comes first. */
  upcoming: UpcomingGame[];
}

/**
 * The team a standings row means, among the league's stored teams: the
 * one with that full name, else the only one with that abbreviation.
 * College abbreviations repeat, so an abbreviation shared by two teams
 * matches neither.
 */
export function findTeam(
  teams: readonly TeamRef[],
  want: { name: string; abbreviation: string | null },
): TeamRef | null {
  const name = want.name.trim().toLowerCase();
  const byName = teams.filter((t) => t.name.trim().toLowerCase() === name);
  if (byName.length === 1) return byName[0] ?? null;
  if (byName.length > 1) return null;
  const abbr = want.abbreviation?.trim().toLowerCase();
  if (!abbr) return null;
  const byAbbr = teams.filter((t) => t.abbreviation?.trim().toLowerCase() === abbr);
  return byAbbr.length === 1 ? (byAbbr[0] ?? null) : null;
}

const UPCOMING_STATUS = new Set(["scheduled", "in_progress", "postponed"]);

/**
 * `team`'s games out of `games` (any order, any of the league's games):
 * finished ones with a score as results, and the ones still to be played
 * or in play as upcoming. A scheduled game whose start is long past was
 * never closed out by the feed, so it is left out of both lists.
 */
export function buildTeamGames(
  league: string,
  team: TeamRef,
  games: readonly FactsGame[],
  now: number,
  staleAfterMs: number = 12 * 60 * 60_000,
  changes: readonly RecentChange[] = [],
): TeamGames {
  const moved = (g: FactsGame): boolean =>
    scheduleChangeNote(
      g.status,
      g.startsAt,
      changes.filter((c) => c.providerEventId === g.providerEventId),
    )?.previousStartsAt !== undefined;
  const mine = games.filter((g) => g.homeTeamKey === team.key || g.awayTeamKey === team.key);
  const results: TeamGameResult[] = [];
  for (const g of [...mine].sort((a, b) => b.startsAt - a.startsAt)) {
    if (g.status !== "final" || g.startsAt > now) continue;
    const r = resultFor(g, team.key);
    if (r) results.push({ ...r, providerEventId: g.providerEventId });
    if (results.length === TEAM_RESULTS) break;
  }
  const upcoming: UpcomingGame[] = [];
  for (const g of [...mine].sort((a, b) => a.startsAt - b.startsAt)) {
    if (!UPCOMING_STATUS.has(g.status)) continue;
    if (g.status === "scheduled" && g.startsAt < now - staleAfterMs) continue;
    if (g.status === "postponed" && g.startsAt < now) continue;
    const home = g.homeTeamKey === team.key;
    const rank = home ? g.awayRank : g.homeRank;
    upcoming.push({
      providerEventId: g.providerEventId,
      date: new Date(g.startsAt).toISOString(),
      opponent: sanitizeProviderString(home ? g.awayTeam : g.homeTeam),
      home,
      status: g.status as UpcomingGame["status"],
      ...(g.timeTbd === true && g.status === "scheduled" ? { timeTbd: true } : {}),
      ...(typeof rank === "number" && Number.isInteger(rank) && rank >= 1 && rank <= 25
        ? { opponentRank: rank }
        : {}),
      ...(moved(g) ? { timeChanged: true } : {}),
      ...(g.status === "in_progress" && g.liveDetail
        ? { liveDetail: sanitizeProviderString(g.liveDetail).slice(0, 32) }
        : {}),
      ...(g.neutralSite === true ? { neutralSite: true } : {}),
      ...(g.neutralSite === true && g.venueName
        ? { venue: sanitizeProviderString(g.venueName).slice(0, 64) }
        : {}),
      ...(g.broadcast && g.status !== "postponed"
        ? { shownOn: sanitizeProviderString(g.broadcast).slice(0, 64) }
        : {}),
    });
    if (upcoming.length === TEAM_UPCOMING) break;
  }
  return {
    league,
    team: sanitizeProviderString(team.name),
    abbreviation: team.abbreviation ? sanitizeProviderString(team.abbreviation) : null,
    results,
    upcoming,
  };
}
