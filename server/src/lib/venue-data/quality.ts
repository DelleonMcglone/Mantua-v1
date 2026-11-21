/**
 * Task 012 (D-164) — data-quality flags on venue prices. Pure. Thresholds
 * are named and documented here, and reported with every flag:
 *  - `extreme_spread`: ask − bid above 0.10 (ten points of probability);
 *  - `jump_without_trade`: the mid moves more than 0.05 between two
 *    consecutive top-of-book rows with no trade received between them;
 *  - `pair_sum_off`: the two outcome tokens' mids sum to more than 0.03
 *    away from 1 (they are complements of one $1 payout).
 * Crossed books (bid ≥ ask), empty and one-sided books, and prices outside
 * [0, 1] are always flagged.
 */

import { roundP } from "./units.ts";

export const EXTREME_SPREAD = 0.1;
export const JUMP = 0.05;
export const PAIR_TOLERANCE = 0.03;

export interface TopLike {
  bestBid: number | null;
  bestAsk: number | null;
  receivedAt: number;
}

const inRange = (p: number | null): boolean => p === null || (p >= 0 && p <= 1);
const mid = (t: TopLike): number | null =>
  t.bestBid === null || t.bestAsk === null ? null : roundP((t.bestBid + t.bestAsk) / 2);

/**
 * Flags on one top of book.
 * @param t best bid and ask (probabilities)
 * @returns zero or more of out_of_range, empty_book, one_sided_book, crossed_book, extreme_spread
 */
export function bookFlags(t: TopLike): string[] {
  if (!inRange(t.bestBid) || !inRange(t.bestAsk)) return ["out_of_range"];
  if (t.bestBid === null && t.bestAsk === null) return ["empty_book"];
  if (t.bestBid === null || t.bestAsk === null) return ["one_sided_book"];
  if (t.bestBid >= t.bestAsk) return ["crossed_book"];
  return roundP(t.bestAsk - t.bestBid) > EXTREME_SPREAD ? ["extreme_spread"] : [];
}

/**
 * Mid jumps with no trade between.
 * @param tops one contract's top rows, oldest first
 * @param tradeTimes that contract's trade receive times
 * @returns each jump: when, and the mid before and after
 */
export function jumpsWithoutTrades(tops: readonly TopLike[], tradeTimes: readonly number[]) {
  const out: { at: number; from: number; to: number }[] = [];
  let prev: { at: number; mid: number } | null = null;
  for (const t of tops) {
    const m = mid(t);
    if (m === null) continue;
    if (prev !== null) {
      const p = prev;
      const traded = tradeTimes.some((x) => x > p.at && x <= t.receivedAt);
      if (Math.abs(m - p.mid) > JUMP && !traded) out.push({ at: t.receivedAt, from: p.mid, to: m });
    }
    prev = { at: t.receivedAt, mid: m };
  }
  return out;
}

/**
 * Do the two outcome tokens' mids add up to about 1?
 * @param midA one token's mid, or null
 * @param midB the other token's mid, or null
 * @returns the flag with the sum, or null (fine, or not both priced)
 */
export function pairSumFlag(midA: number | null, midB: number | null) {
  if (midA === null || midB === null) return null;
  const sum = roundP(midA + midB);
  return Math.abs(sum - 1) > PAIR_TOLERANCE ? { sum, flag: "pair_sum_off" as const } : null;
}
