/**
 * One team's stored games as the server sends them
 * (`GET /api/sports/team-games`, server/src/lib/schedule/team-games.ts),
 * and how an upcoming game reads under its row of the standings. Facts
 * only: scores that happened and dates that are set.
 *
 * Pure: no React, no fetch.
 */
import type { TeamResult } from "./game-facts.ts";
import { FEED_ZONE } from "./periods.ts";
import { liveWords } from "./league-info.ts";

export interface UpcomingGame {
  providerEventId: string;
  /** ISO 8601 UTC. */
  date: string;
  opponent: string;
  home: boolean;
  status: "scheduled" | "in_progress" | "postponed";
  /** True when only the day is known: `date` is then midnight US Eastern
   *  of that day. */
  timeTbd?: boolean;
  /** College: the opponent's national ranking for this game, 1 to 25. */
  opponentRank?: number;
  /** The national networks showing the game in the United States. */
  shownOn?: string;
  /** True when the game is played at a neutral site. */
  neutralSite?: boolean;
  /** Where a neutral-site game is played, when known. */
  venue?: string;
  /** True when the game's start moved recently. */
  timeChanged?: boolean;
  /** For a game being played: where it stands ("End of 2nd"). */
  liveDetail?: string;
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
 * "vs New York Knicks, postponed" for one without a new date, and
 * "vs New York Knicks, Feb 20, time to be announced" for one with a day
 * and no time yet. A time shown is the reader's own. A ranked college
 * opponent is named with its ranking: "vs No. 6 Duke Blue Devils, ...".
 * A game with a known national listing ends with it: "..., on ESPN".
 * A game at a neutral site says so before the listing, since "vs" or "at"
 * is then only how the feed lists the two sides: "..., neutral site".
 * A game whose start moved recently says ", time changed" after its time;
 * the game's own card gives the start it had before.
 */
export function upcomingLine(game: UpcomingGame, locale?: string): string {
  const ranked = game.opponentRank === undefined ? "" : `No. ${String(game.opponentRank)} `;
  const side = `${game.home ? "vs" : "at"} ${ranked}${game.opponent}`;
  const shown = `${game.timeChanged ? ", time changed" : ""}${game.neutralSite ? `, neutral site${game.venue ? ` at ${game.venue}` : ""}` : ""}${game.shownOn ? `, on ${game.shownOn}` : ""}`;
  if (game.status === "in_progress") {
    return `${side}, being played now${game.liveDetail ? ` (${liveWords(game.liveDetail)})` : ""}${shown}`;
  }
  if (game.status === "postponed") return `${side}, postponed`;
  const when = new Date(game.date);
  if (game.timeTbd) {
    // The day on the feed's clock: at midnight Eastern the reader's own
    // clock can still be on the day before.
    const feedDay = when.toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      timeZone: FEED_ZONE,
    });
    return `${side}, ${feedDay}, time to be announced${shown}`;
  }
  const day = when.toLocaleDateString(locale, { month: "short", day: "numeric" });
  const time = when.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  return `${side}, ${day}, ${time}${shown}`;
}
