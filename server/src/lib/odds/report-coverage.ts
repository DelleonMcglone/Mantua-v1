/**
 * Task 001 (D-152) — the coverage and data-quality report, per season.
 *
 * From the schedule, the mapping statuses and every consensus row: how
 * many games, how many matched, how many with a closing line (regular
 * season separately, which is where the ≥95% criterion is measured), the
 * average number of books behind the close, the flags raised on the
 * closing rows plus the game-level flags, the games with no closing line,
 * the provider events that matched nothing, and the market-only baseline
 * — the closing consensus scored against finals, ties excluded and counted.
 * Pure; the script feeds it rows read from the tables.
 */

import { scoreSet, type ScoreSet } from "../forecast/scoring.ts";
import { closingConsensus } from "./as-of.ts";
import { gameFlags } from "./quality.ts";

export interface CoverageInput {
  games: readonly {
    gameId: string;
    season: number;
    seasonType: string;
    kickoffMs: number;
    homeScore: number | null;
    awayScore: number | null;
  }[];
  mapping: readonly { gameId: string | null; status: string; season: number }[];
  consensus: readonly {
    gameId: string;
    asOfMs: number;
    kickoffMs: number;
    homeProb: number;
    bookCount: number;
    flags: readonly string[];
  }[];
}

export interface SeasonCoverage {
  season: number;
  games: number;
  regularSeasonGames: number;
  matchedGames: number;
  withClosingLine: number;
  regularSeasonWithClosingLine: number;
  pctRegularSeasonMatched: number;
  pctRegularSeasonClosing: number;
  avgBooksAtClose: number;
  flagCounts: Record<string, number>;
  gamesMissingClosing: string[];
  unmatchedEvents: number;
  ambiguousEvents: number;
  baseline: ScoreSet & { scored: number; ties: number };
}

const pct = (n: number, d: number): number => (d === 0 ? 0 : n / d);

/** One coverage block per season, ascending. */
export function coverageBySeason(input: CoverageInput): SeasonCoverage[] {
  const bySeason = new Map<number, CoverageInput["games"][number][]>();
  for (const g of input.games) bySeason.set(g.season, [...(bySeason.get(g.season) ?? []), g]);
  const rows = new Map<string, CoverageInput["consensus"][number][]>();
  for (const c of input.consensus) rows.set(c.gameId, [...(rows.get(c.gameId) ?? []), c]);
  const matched = new Set(
    input.mapping.filter((m) => m.status === "matched" && m.gameId).map((m) => m.gameId as string),
  );
  const out: SeasonCoverage[] = [];
  for (const [season, games] of [...bySeason.entries()].sort((a, b) => a[0] - b[0])) {
    const reg = games.filter((g) => g.seasonType === "REG");
    const flagCounts: Record<string, number> = {};
    const bump = (f: string) => (flagCounts[f] = (flagCounts[f] ?? 0) + 1);
    const missing: string[] = [];
    const booksAtClose: number[] = [];
    const pairs: { p: number; y: 0 | 1 }[] = [];
    let ties = 0;
    let withClosing = 0;
    let regWithClosing = 0;
    for (const g of games) {
      const gameRows = rows.get(g.gameId) ?? [];
      const closing = closingConsensus(gameRows);
      for (const f of gameFlags(gameRows, g.kickoffMs)) bump(f);
      if (!closing) {
        missing.push(g.gameId);
        continue;
      }
      withClosing += 1;
      if (g.seasonType === "REG") regWithClosing += 1;
      booksAtClose.push(closing.bookCount);
      for (const f of closing.flags) bump(f);
      if (g.homeScore === null || g.awayScore === null) continue;
      if (g.homeScore === g.awayScore) ties += 1;
      else pairs.push({ p: closing.homeProb, y: g.homeScore > g.awayScore ? 1 : 0 });
    }
    const seasonMapping = input.mapping.filter((m) => m.season === season);
    out.push({
      season,
      games: games.length,
      regularSeasonGames: reg.length,
      matchedGames: games.filter((g) => matched.has(g.gameId)).length,
      withClosingLine: withClosing,
      regularSeasonWithClosingLine: regWithClosing,
      pctRegularSeasonMatched: pct(reg.filter((g) => matched.has(g.gameId)).length, reg.length),
      pctRegularSeasonClosing: pct(regWithClosing, reg.length),
      avgBooksAtClose: pct(
        booksAtClose.reduce((s, n) => s + n, 0),
        booksAtClose.length,
      ),
      flagCounts,
      gamesMissingClosing: missing,
      unmatchedEvents: seasonMapping.filter((m) => m.status === "unmatched").length,
      ambiguousEvents: seasonMapping.filter((m) => m.status === "ambiguous").length,
      baseline: { ...scoreSet(pairs), scored: pairs.length, ties },
    });
  }
  return out;
}
