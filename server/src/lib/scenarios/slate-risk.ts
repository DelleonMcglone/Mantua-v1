/**
 * Task 024 — the slate simulated with correlated games. Each game has a
 * hidden standard normal variable; the home team wins when it falls
 * below the point that gives the game its own probability (a Gaussian
 * copula). The variables are drawn with the correlation matrix the
 * correlation model gives for the games, so each game keeps its
 * probability while games move together. With every correlation zero
 * this is the independent simulation.
 *
 * Each game's hidden variable picks a point on its outcome line, and each
 * position pays what its contract pays there (Task 013's payout
 * probability for that contract: `slate-outcomes.ts`). Corrected
 * 2026-11-23 (Task 029 finding F4-1): positions were settled with the raw
 * P(home) and ties left out.
 *
 * Reported: expected P&L, the probability of a loss, the bad-week
 * percentile, the worst case, the expected loss beyond that percentile,
 * and each game's share of the bad weeks (its mean P&L in them). Seeded.
 */

import { seededRandom } from "../calibration/random.ts";
import { cholesky, inverseNormal, normalFrom } from "./gaussian.ts";
import { gameSegments, type SlateGame, type SlatePosition } from "./slate-outcomes.ts";

export const RISK_SIMULATIONS = 20_000;
export const RISK_SEED = 20261123;
const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/**
 * @param positions the positions
 * @param games each game's P(home | decided), turned into each position's payout regions
 * @param rho the correlation between two games' home results; zero for independence
 * @param o the bad-week percentile, the number of simulations and the seed
 */
export function slateRisk(
  positions: readonly SlatePosition[],
  games: readonly SlateGame[],
  rho: (a: string, b: string) => number = () => 0,
  o: { percentile?: number; simulations?: number; seed?: number } = {},
) {
  const used = games.filter((g) => positions.some((p) => p.gameId === g.gameId));
  const n = o.simulations ?? RISK_SIMULATIONS;
  const q = o.percentile ?? 0.05;
  const matrix = used.map((a, i) => used.map((b, j) => (i === j ? 1 : rho(a.gameId, b.gameId))));
  const { l, scaled } = cholesky(matrix);
  // each piece of a game's outcome line, with the hidden variable's upper cut for it
  const segs = used.map((g) =>
    gameSegments(positions, g).map((x) => ({ ...x, z: inverseNormal(x.upper) })),
  );
  const normal = normalFrom(seededRandom(o.seed ?? RISK_SEED));
  const runs: { total: number; by: number[] }[] = [];
  for (let s = 0; s < n; s += 1) {
    const e = used.map(() => normal());
    const by = used.map((_, i) => {
      let z = 0;
      for (let j = 0; j <= i; j += 1) z += l[i][j] * e[j];
      return (segs[i].find((x) => z < x.z) ?? segs[i].at(-1))?.pnl ?? 0;
    });
    runs.push({ total: by.reduce((a, x) => a + x, 0), by });
  }
  runs.sort((a, b) => a.total - b.total);
  const tail = runs.slice(0, Math.max(Math.floor(n * q), 1));
  const mean = (xs: readonly number[]) =>
    xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0;
  return {
    games: used.length,
    positions: positions.length,
    simulations: n,
    expectedPnl: r2(mean(runs.map((r) => r.total))),
    probabilityOfLoss: r4(runs.filter((r) => r.total < 0).length / n),
    /** The P&L at the bad-week percentile. */
    badWeek: r2(tail.at(-1)?.total ?? 0),
    worstCase: r2(runs.at(0)?.total ?? 0),
    /** The mean P&L of the weeks at or below the percentile. */
    expectedShortfall: r2(mean(tail.map((r) => r.total))),
    percentile: q,
    /** Each game's mean P&L in those weeks, most damaging first: they add up to the expected shortfall. */
    contributions: used
      .map((g, k) => ({ gameId: g.gameId, inBadWeeks: r2(mean(tail.map((r) => r.by[k]))) }))
      .sort((a, b) => a.inBadWeeks - b.inBadWeeks),
    /** Below 1 when the correlation matrix had to be pulled toward independence to be usable. */
    correlationScaled: scaled,
  };
}
