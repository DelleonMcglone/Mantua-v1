/**
 * Task 029 fix F4-1 — one game's outcomes as the slate simulations
 * (Tasks 019 and 024) take them. The game's outcome line (0 = the home
 * team's best, 1 = the away team's best) is cut wherever one of its
 * positions' payoffs changes; each piece has its width (its probability),
 * its upper end, and the game's P&L there. Every payoff comes from the
 * position's own payout regions (`payoutRegions`, Task 013's payout
 * probability for that contract), so the raw P(home) never meets a price
 * here. Pure.
 */

import { settlePnl } from "../sizing/backtest.ts";
import { payoffAt, payoutRegions, type PayoutRule } from "./position-payout.ts";

export interface SlatePosition {
  gameId: string;
  /** True when the position pays on the home team. */
  paysOnHome: boolean;
  contracts: number;
  /** Net effective price per contract, and the part a void would not refund. */
  price: number;
  notRefunded: number;
  /** The held contract's spec and season type; null values it at its price, and says so. */
  rule: PayoutRule | null;
}
export interface SlateGame {
  gameId: string;
  /** The game's two-way P(home | decided), only ever turned into payout regions; null when none. */
  pHome: number | null;
}
export interface Segment {
  width: number;
  upper: number;
  pnl: number;
}

const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;

/**
 * @param positions the slate's positions (those on other games are ignored)
 * @param game the game
 */
export function gameSegments(positions: readonly SlatePosition[], game: SlateGame): Segment[] {
  const mine = positions
    .filter((p) => p.gameId === game.gameId)
    .map((p) => ({ p, r: payoutRegions(p.rule, game.pHome, p.price, p.paysOnHome) }));
  const cuts = new Set([0, 1]);
  for (const { p, r } of mine)
    for (const c of [r.full, r.full + r.tie])
      cuts.add(Math.min(Math.max(p.paysOnHome ? c : 1 - c, 0), 1));
  const at = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let k = 1; k < at.length; k++) {
    const [lo, hi] = [at[k - 1], at[k]];
    if (hi - lo <= 1e-12) continue;
    const u = (lo + hi) / 2;
    const pnl = mine.reduce((a, { p, r }) => {
      const o = payoffAt(r, p.paysOnHome, u);
      return a + settlePnl(p, p.contracts, o.payout, o.voided);
    }, 0);
    out.push({ width: hi - lo, upper: hi, pnl: r2(pnl) });
  }
  return out;
}

/** @returns the piece of the line a point falls in */
export const segmentAt = (s: readonly Segment[], u: number): Segment =>
  s.find((x) => u < x.upper) ?? (s.at(-1) as Segment);

/**
 * Positions valued at their price because no payout probability could be computed.
 * @param positions the slate's positions
 * @param games each game's P(home | decided)
 */
export function pricedPositions(positions: readonly SlatePosition[], games: readonly SlateGame[]) {
  return positions.flatMap((p) => {
    const g = games.find((x) => x.gameId === p.gameId);
    const r = payoutRegions(p.rule, g?.pHome ?? null, p.price, p.paysOnHome);
    return r.basis === "price" ? [{ gameId: p.gameId, reason: r.reason ?? "" }] : [];
  });
}
