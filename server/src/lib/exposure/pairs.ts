/**
 * Task 024 — the pairs of games a correlation is estimated from. A
 * game's standardized error for a team is (won − p) ÷ √(p(1 − p)), with
 * p the probability given to that team before kickoff. Two games of one
 * season make a pair: of the same team (each error taken for the shared
 * team), of the same week, or other (each error taken for the home
 * team). The product of a pair's two errors is what gets averaged. Pure.
 */

export interface GameError {
  season: number;
  week: number;
  gameId: string;
  home: string;
  away: string;
  /** The probability given to the home team before kickoff, in (0, 1). */
  pHome: number;
  homeWon: boolean;
}
export const PAIR_KINDS = ["same_team", "same_week", "other"] as const;
export type PairKind = (typeof PAIR_KINDS)[number];
export const FIT_SEED = 20261123;
export interface Pair {
  kind: PairKind;
  /** The later game's (season, week), as one number: the pair is known from then. */
  block: number;
  product: number;
}

/** A game's standardized error for one of its teams. */
export function errorFor(g: GameError, team: string): number {
  const p = team === g.home ? g.pHome : 1 - g.pHome;
  const won = (team === g.home) === g.homeWon ? 1 : 0;
  return (won - p) / Math.sqrt(p * (1 - p));
}

/** Every pair of games in one season, with its kind and the product of its two errors. */
export function pairsOf(games: readonly GameError[]): Pair[] {
  const out: Pair[] = [];
  for (let i = 0; i < games.length; i += 1)
    for (let j = i + 1; j < games.length; j += 1) {
      const [a, b] = [games[i], games[j]];
      if (a.season !== b.season) continue;
      const shared = [a.home, a.away].find((t) => t === b.home || t === b.away);
      const block = Math.max(a.season * 100 + a.week, b.season * 100 + b.week);
      if (shared)
        out.push({ kind: "same_team", block, product: errorFor(a, shared) * errorFor(b, shared) });
      else
        out.push({
          kind: a.week === b.week ? "same_week" : "other",
          block,
          product: errorFor(a, a.home) * errorFor(b, b.home),
        });
    }
  return out;
}
