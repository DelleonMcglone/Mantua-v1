/**
 * Task 024 — how concentrated the portfolio is.
 *
 *   shares      of capital in open positions by factor, signal, venue and
 *               settlement source. A position's capital is split across
 *               the Task 009 factors behind its edge; one with no
 *               attribution (opened outside Mantua) is "unattributed".
 *   largest     the largest single game exposure as a share of capital in
 *               positions, and the five largest together
 *   HHI         the sum of squared game shares: 1 for one game, 1/n for n
 *               equal games
 *   effective   the number of independent bets the portfolio is worth:
 *   bets        (Σ w)² ÷ Σᵢ Σⱼ wᵢ wⱼ ρᵢⱼ over games, with ρ from the
 *               correlation model (1 on the diagonal). With no
 *               correlation it is 1 ÷ HHI; positive correlation lowers it.
 *
 * Exposure is by game, at cost, with both sides of a game netted to the
 * game's largest loss. Pure.
 */

import { byGameOutcome } from "./outcomes.ts";
import { keyOf, r4, type AllocationKey, type ExposurePosition } from "./types.ts";

export const UNATTRIBUTED = "unattributed";
/** The correlation between two games' results for the portfolio, in [−1, 1]; 0 when independent. */
export type Rho = (gameA: string, gameB: string) => number;

/** The share of capital in open positions on each value of a key, largest first. */
export function sharesBy(positions: readonly ExposurePosition[], key: AllocationKey | "factor") {
  const total = positions.reduce((a, p) => a + p.cost, 0);
  const by = new Map<string, number>();
  for (const p of positions) {
    const parts =
      key !== "factor"
        ? [{ name: keyOf(p, key), share: 1 }]
        : p.factors && p.factors.length > 0
          ? p.factors.map((f) => ({ name: f.factor, share: f.share }))
          : [{ name: UNATTRIBUTED, share: 1 }];
    const whole = parts.reduce((a, x) => a + Math.abs(x.share), 0) || 1;
    for (const x of parts)
      by.set(x.name, (by.get(x.name) ?? 0) + (p.cost * Math.abs(x.share)) / whole);
  }
  return [...by]
    .map(([name, capital]) => ({
      name,
      capital: Math.round(capital * 100) / 100,
      share: total > 0 ? r4(capital / total) : 0,
    }))
    .sort((a, b) => b.capital - a.capital || a.name.localeCompare(b.name));
}

/**
 * @param positions the open positions
 * @param rho the correlation between games (the independent model when omitted)
 */
export function concentration(positions: readonly ExposurePosition[], rho: Rho = () => 0) {
  const games = byGameOutcome(positions)
    .map((g) => ({ gameId: g.gameId, w: -g.maxLoss }))
    .filter((g) => g.w > 0)
    .sort((a, b) => b.w - a.w);
  const total = games.reduce((a, g) => a + g.w, 0);
  if (total <= 0)
    return {
      games: 0,
      largest: null,
      largestShare: 0,
      top5Share: 0,
      hhi: 0,
      effectiveBets: 0,
      effectiveBetsIndependent: 0,
    };
  const shares = games.map((g) => g.w / total);
  const hhi = shares.reduce((a, s) => a + s * s, 0);
  const quad = games.reduce(
    (a, gi, i) =>
      a +
      games.reduce((b, gj, j) => b + gi.w * gj.w * (i === j ? 1 : rho(gi.gameId, gj.gameId)), 0),
    0,
  );
  return {
    games: games.length,
    largest: games.at(0)?.gameId ?? null,
    largestShare: r4(shares.at(0) ?? 0),
    top5Share: r4(shares.slice(0, 5).reduce((a, s) => a + s, 0)),
    hhi: r4(hhi),
    /** With the correlation model. Never above the number of games. */
    effectiveBets: quad > 0 ? r4(Math.min((total * total) / quad, games.length)) : 0,
    effectiveBetsIndependent: r4(1 / hhi),
  };
}
