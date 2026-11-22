/**
 * Task 024 — estimating how game results move together, from model
 * errors out of sample (never a vault season).
 *
 * A game's standardized error for a team is (won − p) ÷ √(p(1 − p)),
 * with p the probability given to that team before kickoff. The
 * correlation of two errors is the mean of their products.
 *
 *   same team   two games of one season that share a team, each error
 *               taken for that team
 *   same week   two games of one week with no shared team, each error
 *               taken for the home team: what one signal version, wrong
 *               in one direction, would do to a slate
 *   other       two games of one season in different weeks with no
 *               shared team: expected near zero, estimated to check
 *
 * Every estimate is shrunk toward zero by a factor λ chosen by
 * walk-forward validation: for each week in turn, λ × the estimate from
 * earlier weeks is scored against that week's own pairs, and the λ with
 * the least squared error is kept. Each estimate has a seeded bootstrap
 * interval over weeks, and is flagged when it rests on few pairs. Pure.
 */

import { bootstrapStatCi } from "../calibration/bootstrap.ts";
import { isVaultSeason } from "../vault/seasons.ts";
import {
  FIT_SEED,
  PAIR_KINDS,
  pairsOf,
  type GameError,
  type Pair,
  type PairKind,
} from "./pairs.ts";
import { r4 } from "./types.ts";

/** Each block's pairs as a sum and a count, in time order: all the estimates need. */
function blocksOf(pairs: readonly Pair[]): { block: number; sum: number; n: number }[] {
  const by = new Map<number, { block: number; sum: number; n: number }>();
  for (const p of pairs) {
    const b = by.get(p.block) ?? { block: p.block, sum: 0, n: 0 };
    b.sum += p.product;
    b.n += 1;
    by.set(p.block, b);
  }
  return [...by.values()].sort((x, y) => x.block - y.block);
}

/** The shrinkage factor with the least walk-forward squared error; the smallest on a tie. */
export function chooseShrink(pairs: readonly Pair[], grid: readonly number[]): number {
  const blocks = blocksOf(pairs);
  const loss = grid.map(() => 0);
  let [sum, n] = [0, 0];
  for (const b of blocks) {
    if (n > 0)
      grid.forEach((lambda, k) => {
        loss[k] += b.n * (lambda * (sum / n) - b.sum / b.n) ** 2;
      });
    sum += b.sum;
    n += b.n;
  }
  const best = Math.min(...loss);
  return Math.min(...grid.filter((_, k) => loss[k] <= best + 1e-12));
}

/**
 * @param games out-of-sample games with the probability given before kickoff
 * @param o the shrinkage grid and the number of pairs below which an estimate is flagged
 * @returns one estimate per kind of pair
 * @throws when a game is from a vault season
 */
export function fitCorrelation(
  games: readonly GameError[],
  o: { shrinkGrid: readonly number[]; minPairs: number },
) {
  const vault = games.find((g) => isVaultSeason(g.season));
  if (vault)
    throw new Error(
      `correlation is never estimated on vault data (season ${String(vault.season)})`,
    );
  const usable = games.filter((g) => g.pHome > 0 && g.pHome < 1);
  const all = pairsOf(usable);
  return Object.fromEntries(
    PAIR_KINDS.map((kind, k) => {
      const mine = all.filter((p) => p.kind === kind);
      const by = blocksOf(mine);
      const total = by.reduce((x, c) => x + c.n, 0);
      const raw = total > 0 ? by.reduce((x, c) => x + c.sum, 0) / total : null;
      // resample whole weeks: pairs within a week are not independent of each other
      const ci = bootstrapStatCi(
        by.length,
        (idx) => {
          const count = idx.reduce((x, i) => x + by[i].n, 0);
          return count > 0 ? idx.reduce((x, i) => x + by[i].sum, 0) / count : null;
        },
        { seed: FIT_SEED + k },
      );
      const lambda = raw === null ? 0 : chooseShrink(mine, o.shrinkGrid);
      return [
        kind,
        {
          pairs: mine.length,
          raw: raw === null ? null : r4(raw),
          lambda,
          /** The estimate in use: the raw mean shrunk toward zero. */
          rho: raw === null ? 0 : r4(lambda * raw),
          ci: ci && raw !== null ? { lo: r4(ci.lo), hi: r4(ci.hi) } : null,
          small: mine.length < o.minPairs,
        },
      ];
    }),
  ) as Record<
    PairKind,
    {
      pairs: number;
      raw: number | null;
      lambda: number;
      rho: number;
      ci: { lo: number; hi: number } | null;
      small: boolean;
    }
  >;
}
export type Estimates = ReturnType<typeof fitCorrelation>;
