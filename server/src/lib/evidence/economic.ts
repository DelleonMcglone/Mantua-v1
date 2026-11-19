/**
 * Task 007 — the economic check, illustrative only and never a verdict.
 * Flat one-unit stakes at the quoted price (American odds, vig included):
 * for each game, the side whose expected profit under the model,
 *   EV = p · (decimal − 1) · (1 − fee) − (1 − p),
 * is largest is bet when it exceeds the threshold. A fee on winnings
 * models exchange commission. Returns profit, return per unit staked and
 * a seeded bootstrap interval over bets. Pure.
 */

import { bootstrapMeanCi } from "../calibration/bootstrap.ts";

/** Decimal odds from American odds (+150 → 2.5, −200 → 1.5). */
export const americanToDecimal = (a: number): number => (a > 0 ? 1 + a / 100 : 1 + 100 / -a);

export interface PricedGame {
  gameId: string;
  pModel: number;
  homeOdds: number;
  awayOdds: number;
  y: 0 | 1;
}

export interface BetOpts {
  threshold: number;
  feeOnWinnings: number;
  seed: number;
  resamples: number;
}

export interface BetResult {
  games: number;
  bets: number;
  profit: number;
  /** Profit per unit staked. */
  roi: number | null;
  roiCi: [number, number] | null;
  hitRate: number | null;
}

export function simulateBets(games: readonly PricedGame[], o: BetOpts): BetResult {
  const results: number[] = [];
  let wins = 0;
  for (const g of games) {
    const sides = [
      { p: g.pModel, dec: americanToDecimal(g.homeOdds), won: g.y === 1 },
      { p: 1 - g.pModel, dec: americanToDecimal(g.awayOdds), won: g.y === 0 },
    ].map((s) => ({ ...s, ev: s.p * (s.dec - 1) * (1 - o.feeOnWinnings) - (1 - s.p) }));
    const best = sides[0].ev >= sides[1].ev ? sides[0] : sides[1];
    if (best.ev <= o.threshold) continue;
    if (best.won) wins += 1;
    results.push(best.won ? (best.dec - 1) * (1 - o.feeOnWinnings) : -1);
  }
  const ci = bootstrapMeanCi(results, { seed: o.seed, resamples: o.resamples });
  const profit = results.reduce((s, x) => s + x, 0);
  return {
    games: games.length,
    bets: results.length,
    profit,
    roi: results.length ? profit / results.length : null,
    roiCi: ci ? [ci.lo, ci.hi] : null,
    hitRate: results.length ? wins / results.length : null,
  };
}
