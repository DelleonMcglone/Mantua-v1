/**
 * A schedule game's facts as the server sends them
 * (`GET /api/sports/game-facts`, server/src/lib/schedule/game-facts.ts),
 * and how one result reads on the card. Facts only: there is no
 * probability in this shape, and the card adds none.
 */
export interface TeamResult {
  date: string;
  opponent: string;
  home: boolean;
  teamScore: number;
  opponentScore: number;
  outcome: "W" | "L" | "D";
}

/** A side's stored results this season, counted from `since`. */
export interface TeamRecord {
  wins: number;
  losses: number;
  draws: number;
  since: string;
}

export interface GameFacts {
  league: string;
  providerEventId: string;
  venue: string | null;
  neutralSite: boolean;
  home: { recent: TeamResult[]; record?: TeamRecord | null };
  away: { recent: TeamResult[]; record?: TeamRecord | null };
  meetings: TeamResult[];
  resultsSince: string | null;
}

/** A result older than this carries its year: it is from another season. */
const YEAR_AFTER_MS = 300 * 86_400_000;

/**
 * "W 110-99 vs NY, Dec 10", or "L 16-27 vs WKU, Dec 23, 2025" for a
 * result from about a year back, so last season's bowl game does not read
 * as this month's.
 */
export function resultLine(result: TeamResult, locale?: string, now: number = Date.now()): string {
  const played = new Date(result.date);
  const date = played.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    ...(now - played.getTime() > YEAR_AFTER_MS ? { year: "numeric" as const } : {}),
  });
  return `${result.outcome} ${String(result.teamScore)}-${String(result.opponentScore)} ${
    result.home ? "vs" : "at"
  } ${result.opponent}, ${date}`;
}

/** "2 wins, 1 loss, 1 draw" for a run of results; null when there are none. */
export function formLine(results: readonly TeamResult[]): string | null {
  if (results.length === 0) return null;
  const count = (o: TeamResult["outcome"]): number => results.filter((r) => r.outcome === o).length;
  const part = (n: number, one: string, many: string): string | null =>
    n === 0 ? null : `${String(n)} ${n === 1 ? one : many}`;
  return [
    part(count("W"), "win", "wins"),
    part(count("L"), "loss", "losses"),
    part(count("D"), "draw", "draws"),
  ]
    .filter((p): p is string => p !== null)
    .join(", ");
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
