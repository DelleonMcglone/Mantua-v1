/**
 * A schedule game's facts as the server sends them
 * (`GET /api/sports/game-facts`, server/src/lib/schedule/game-facts.ts),
 * and how one result reads on the card. Facts only: there is no
 * probability in this shape, and the card adds none.
 */

import { endingWords } from "./league-info.ts";
export interface TeamResult {
  date: string;
  opponent: string;
  home: boolean;
  teamScore: number;
  opponentScore: number;
  outcome: "W" | "L" | "D";
  /** True when the game was at a neutral site. */
  neutralSite?: boolean;
  /** Where a neutral-site game was played, when known. */
  venue?: string;
  /** How the game ended past regular time, in the feed's words ("Final/OT"). */
  finalDetail?: string;
  /** A tie settled by a penalty shootout: each side's shootout score. */
  teamShootout?: number;
  opponentShootout?: number;
}

/** A side's stored results this season, counted from `since`. */
export interface TeamRecord {
  wins: number;
  losses: number;
  draws: number;
  since: string;
}

/** A side's line in its league's stored table. */
export interface TeamStanding {
  /** Null where the stored order is not the league's official one. */
  place: number | null;
  of: number;
  /** Null when the league has a single table. */
  group: string | null;
  record: string | null;
  points: number | null;
  season: string;
  /** ms epoch. */
  updatedAt: number;
  /** College: the team's place in the national poll, and the poll's name. */
  ranking?: { place: number; poll: string };
}

export interface GameFacts {
  league: string;
  providerEventId: string;
  venue: string | null;
  neutralSite: boolean;
  home: { recent: TeamResult[]; record?: TeamRecord | null; standing?: TeamStanding | null };
  away: { recent: TeamResult[]; record?: TeamRecord | null; standing?: TeamStanding | null };
  meetings: TeamResult[];
  resultsSince: string | null;
}

/** A result older than this carries its year: it is from another season. */
const YEAR_AFTER_MS = 300 * 86_400_000;

/**
 * "W 110-99 vs NY, Dec 10", or "L 16-27 vs WKU, Dec 23, 2025" for a
 * result from about a year back, so last season's bowl game does not read
 * as this month's. A game past regular time says so after the score:
 * "W 3-2 (shootout) vs BOS", and a tie settled on penalties says who went
 * through: "D 2-2 (won 4-3 on penalties) vs BHA". A game at a neutral site ends ", neutral site", since
 * "vs" or "at" is then only how the feed listed the two sides.
 */
export function resultLine(result: TeamResult, locale?: string, now: number = Date.now()): string {
  const played = new Date(result.date);
  const date = played.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(now - played.getTime() > YEAR_AFTER_MS ? { year: "numeric" as const } : {}),
  });
  // A tie settled on penalties says who went through: "won 4-3 on
  // penalties". The outcome stays D, as the game itself was drawn.
  const ending =
    typeof result.teamShootout === "number" &&
    typeof result.opponentShootout === "number" &&
    result.teamShootout !== result.opponentShootout
      ? `${result.teamShootout > result.opponentShootout ? "won" : "lost"} ${String(
          result.teamShootout,
        )}-${String(result.opponentShootout)} on penalties`
      : endingWords(result.finalDetail);
  return `${result.outcome} ${String(result.teamScore)}-${String(result.opponentScore)}${
    ending === null ? "" : ` (${ending})`
  } ${result.home ? "vs" : "at"} ${result.opponent}, ${date}${
    result.neutralSite ? `, neutral site${result.venue ? ` at ${result.venue}` : ""}` : ""
  }`;
}

/** "2 wins, 1 loss, 1 draw" for a run of results; null when there are none. */
export function formLine(results: readonly TeamResult[]): string | null {
  if (results.length === 0) return null;
  const count = (o: TeamResult["outcome"]): number => results.filter((r) => r.outcome === o).length;
  const part = (n: number, one: string, many: string): string | null =>
    n === 0 ? null : `${String(n)} ${n === 1 ? one : many}`;
  const line = [
    part(count("W"), "win", "wins"),
    part(count("L"), "loss", "losses"),
    part(count("D"), "draw", "draws"),
  ]
    .filter((p): p is string => p !== null)
    .join(", ");
  // How many of them went to overtime, a shootout, extra innings or the like.
  const long = results.filter((r) => endingWords(r.finalDetail) !== null).length;
  return long === 0 ? line : `${line} (${String(long)} past regular time)`;
}

/** The line that says how far back the results go. */
export function sinceLine(facts: Pick<GameFacts, "resultsSince">, locale?: string): string | null {
  if (!facts.resultsSince) return null;
  const date = new Date(facts.resultsSince).toLocaleDateString(locale, {
    month: "long",
    day: "numeric",
  });
  return `Results since ${date} only. This is not a season record.`;
}

/**
 * "Since Oct 22: 14 wins, 9 losses". It names the date it counts from and
 * is never called a season record: it is what is stored.
 */
export function recordLine(record: TeamRecord, locale?: string, timeZone?: string): string {
  const since = new Date(record.since).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    timeZone,
  });
  const part = (n: number, one: string, many: string): string | null =>
    n === 0 ? null : `${String(n)} ${n === 1 ? one : many}`;
  const counts = [
    part(record.wins, "win", "wins"),
    part(record.losses, "loss", "losses"),
    part(record.draws, "draw", "draws"),
  ]
    .filter((p): p is string => p !== null)
    .join(", ");
  return `Since ${since}: ${counts}`;
}

/** "1st", "2nd", "3rd", "11th", "22nd". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${suffix}`;
}

/**
 * A side's place in the table: "2nd of 15 in Eastern Conference · 17-8",
 * "12th of 20 · 20 points", or for a college team, whose stored order is
 * not the conference's official one, "Big Ten Conference · 11-2". A
 * ranked college team's line opens with its place in the national poll:
 * "No. 6 in AP Top 25 (Week 6) · Big Ten Conference · 11-2".
 */
export function standingLine(standing: TeamStanding): string {
  const where =
    standing.place === null
      ? standing.group
      : `${ordinal(standing.place)} of ${String(standing.of)}${
          standing.group ? ` in ${standing.group}` : ""
        }`;
  // Hockey's record already carries its points; soccer's record is wins,
  // draws, losses, which reads wrongly beside other sports, so its points
  // stand alone.
  const figure = standing.record?.includes("PTS")
    ? standing.record
    : standing.points !== null
      ? `${String(standing.points)} ${standing.points === 1 ? "point" : "points"}`
      : standing.record;
  const poll = standing.ranking
    ? `No. ${String(standing.ranking.place)} in ${standing.ranking.poll}`
    : null;
  return [poll, where, figure].filter((p): p is string => p !== null && p !== "").join(" · ");
}

/** "Table places as of Dec 13." */
export function standingsAsOf(updatedAt: number, locale?: string, timeZone?: string): string {
  const day = new Date(updatedAt).toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    timeZone,
  });
  return `Table places as of ${day}.`;
}
