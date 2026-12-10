/**
 * Task 115 — win-loss-tie records shared by the trends and the playoff
 * picture: a set of a team's games, and every team's regular-season win
 * rate. Pure.
 */
import type { SeasonGame, TeamView } from "./types.ts";

export interface Record3 {
  wins: number;
  losses: number;
  ties: number;
}

/** Wins, losses and ties of a set of a team's games. */
export function record3(views: readonly TeamView[]): Record3 {
  return {
    wins: views.filter((v) => v.margin > 0).length,
    losses: views.filter((v) => v.margin < 0).length,
    ties: views.filter((v) => v.margin === 0).length,
  };
}

/** Win rate (ties half) of every team over the regular-season games. */
export function winRates(games: readonly SeasonGame[]): Map<string, number> {
  const tally = new Map<string, { won: number; played: number }>();
  for (const g of games.filter((x) => x.phase === "regular")) {
    for (const [key, home] of [
      [g.homeKey, true],
      [g.awayKey, false],
    ] as const) {
      const t = tally.get(key) ?? { won: 0, played: 0 };
      const m = home ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;
      tally.set(key, { won: t.won + (m > 0 ? 1 : m === 0 ? 0.5 : 0), played: t.played + 1 });
    }
  }
  return new Map([...tally].map(([k, t]) => [k, t.won / t.played]));
}
