/**
 * One team's stored games as the server sends them
 * (`GET /api/sports/team-games`, server/src/lib/schedule/team-games.ts),
 * and how an upcoming game reads under its row of the standings. Facts
 * only: scores that happened and dates that are set.
 *
 * Pure: no React, no fetch.
 */
import type { TeamResult } from "./game-facts.ts";

export interface UpcomingGame {
  providerEventId: string;
  /** ISO 8601 UTC. */
  date: string;
  opponent: string;
  home: boolean;
  status: "scheduled" | "in_progress" | "postponed";
}

/** A result with the game it is from. The id is absent from an answer
 *  cached before the server sent it. */
export type TeamGameResult = TeamResult & { providerEventId?: string };

export interface TeamGames {
  league: string;
  team: string;
  abbreviation: string | null;
  results: TeamGameResult[];
  upcoming: UpcomingGame[];
}

/** The request path for a standings row's team. */
export function teamGamesPath(leagueId: string, team: string, abbreviation: string): string {
  const query = new URLSearchParams({ league: leagueId, team });
  if (abbreviation !== "") query.set("abbr", abbreviation);
  return `/api/sports/team-games?${query.toString()}`;
}

/**
 * "vs New York Knicks, Dec 16, 7:30 PM" for a game with a set start,
 * "vs New York Knicks, being played now" for one in play, and
 * "vs New York Knicks, postponed" for one without a new date. The time
 * is the reader's own.
 */
export function upcomingLine(game: UpcomingGame, locale?: string): string {
  const side = `${game.home ? "vs" : "at"} ${game.opponent}`;
  if (game.status === "in_progress") return `${side}, being played now`;
  if (game.status === "postponed") return `${side}, postponed`;
  const when = new Date(game.date);
  const day = when.toLocaleDateString(locale, { month: "short", day: "numeric" });
  const time = when.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  return `${side}, ${day}, ${time}`;
}
