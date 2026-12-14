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

export interface GameFacts {
  league: string;
  providerEventId: string;
  venue: string | null;
  neutralSite: boolean;
  home: { recent: TeamResult[] };
  away: { recent: TeamResult[] };
  meetings: TeamResult[];
  resultsSince: string | null;
}

/** "W 110-99 vs NY, Dec 10" */
export function resultLine(result: TeamResult, locale?: string): string {
  const date = new Date(result.date).toLocaleDateString(locale, { month: "short", day: "numeric" });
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
