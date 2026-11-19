/**
 * Task 005 — independent model 1: a margin rating (ridge regression on
 * point margins, the SRS / Bradley–Terry family).
 *
 * At a decision time, every team's rating is fitted at once from the final
 * margins KNOWN then (kickoff + 3.5 h): margin = r_home − r_away + h·home,
 * minimising Σ w·residual² + λ·Σ r², with h free. Weights decay with age
 * (half-life in weeks) and the previous season's games count `prevWeight`
 * — the preseason prior is last season's results, shrunk by λ. Output is
 * the expected home margin in points; the walk-forward fit maps it to a
 * probability. Final scores only; no market input. Pure.
 */

import type { BenchGame } from "../benchmark/forecaster.ts";
import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import { solve } from "../adjust/ridge.ts";

export interface MarginParams {
  halfLifeWeeks: number;
  prevWeight: number;
  lambda: number;
}

export const MARGIN_GRID: MarginParams[] = [];
for (const halfLifeWeeks of [6, 12, 1000])
  for (const prevWeight of [0.3, 0.6])
    for (const lambda of [2, 8]) MARGIN_GRID.push({ halfLifeWeeks, prevWeight, lambda });

const WEEK = 7 * 86_400_000;

/**
 * Expected home margin for `game` at `asOfMs`, or null when no prior game is known.
 * @param games all games (any order); only this and the previous season's finals are read
 */
export function marginAt(
  games: readonly BenchGame[],
  game: BenchGame,
  asOfMs: number,
  p: MarginParams,
): number | null {
  const known = games.filter(
    (g) =>
      g.homeScore !== null &&
      g.awayScore !== null &&
      g.kickoffMs + GAME_DURATION_MS <= asOfMs &&
      (g.season === game.season || g.season === game.season - 1),
  );
  if (known.length === 0) return null;
  const teams = [...new Set([game.home, game.away, ...known.flatMap((g) => [g.home, g.away])])];
  const idx = new Map(teams.map((t, i) => [t, i]));
  const n = teams.length + 1; // + home edge
  const a = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j && i < teams.length ? p.lambda : 0)),
  );
  const b = Array.from({ length: n }, () => 0);
  for (const g of known) {
    const w =
      (g.season === game.season ? 1 : p.prevWeight) *
      0.5 ** ((asOfMs - g.kickoffMs) / WEEK / p.halfLifeWeeks);
    const x: [number, number][] = [
      [idx.get(g.home) as number, 1],
      [idx.get(g.away) as number, -1],
    ];
    if (!g.neutral) x.push([teams.length, 1]);
    const m = (g.homeScore as number) - (g.awayScore as number);
    for (const [i, xi] of x) {
      b[i] += w * xi * m;
      for (const [j, xj] of x) a[i][j] += w * xi * xj;
    }
  }
  a[teams.length][teams.length] += 1e-6;
  const r = solve(a, b);
  if (!r) return null;
  return (
    r[idx.get(game.home) as number] -
    r[idx.get(game.away) as number] +
    (game.neutral ? 0 : r[teams.length])
  );
}
