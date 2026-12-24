/**
 * Task 026 — drawdowns from the equity curve, so that money moved in or
 * out neither makes nor hides one.
 *
 *   %   from a time-weighted index: each part of a day returns its P&L ÷
 *       the money it was made on (`series-read.ts`), and the index is the
 *       running product. Drawdown % = index ÷ its running peak − 1.
 *       Winning back a loss takes the dollars lost, or the percentage lost
 *       of the money the gain is made on, whichever is more. With the same
 *       money throughout the two are equal, and this is the running product
 *       itself. On less money (after a withdrawal or a reset to a smaller
 *       account) a few dollars are a large percentage, but win back only
 *       those dollars. So the size of the account never makes a recovery.
 *   $   from cumulative P&L (equity less every deposit, withdrawal,
 *       transfer and adjustment): drawdown $ = cumulative P&L − its
 *       highest value while the index was at its peak. Exact micro-units.
 *
 * An episode starts at a peak, reaches its low point, and ends when the
 * index regains the peak; one still under water is ongoing. A drawdown
 * that starts in one season and runs into the next is one episode. Pure.
 */

import type { Micro } from "../pnl/dec.ts";

export interface Day {
  /** The end of the day, unix ms. */
  t: number;
  /** Equity at the start and end of the day, and the day's P&L (Task 023). */
  startEquity: Micro;
  endEquity: Micro;
  pnl: Micro;
  /**
   * The P&L in parts, in the order they were made, each with the money it
   * was made on and, in a day cut in pieces, the end of its piece. They add up to `pnl`. Without them the day is one part, on
   * its starting equity and any money added.
   */
  parts?: readonly { pnl: Micro; base: Micro; t?: number }[];
  /** Whether the day's figure rests on a stale mark or does not tie out. */
  stale: boolean;
}
export interface Episode {
  peakAt: number;
  troughAt: number;
  recoveredAt: number | null;
  /** The deepest drawdown, as a share of the peak index (negative) and in dollars of P&L. */
  depthPct: number;
  depthUsd: Micro;
  /** From the peak to the recovery (or to the last day, when ongoing), and from the low point to the recovery. */
  lengthDays: number;
  daysToRecover: number | null;
}
const DAY = 86_400_000;
const r6 = (x: number): number => Math.round(x * 1e6) / 1e6 + 0;

/** A loss not yet won back: the share of the index it left (0 to 1), and the money still to win. */
interface Loss {
  left: number;
  money: number;
}
/** The index's peak, and the losses since. The index is the peak times what each loss left. */
interface Curve {
  peak: number;
  lost: Loss[];
}
const below = (c: Curve): number => c.lost.reduce((a, l) => a * l.left, 1) - 1;
/** Rounding that is not a difference: a billionth. */
const EPS = 1e-9;

/** The money that was left when a loss was made: a gain made on as much wins it back dollar for dollar. */
const moneyLeft = (l: Loss): number => (l.left < 1 ? (l.money * l.left) / (1 - l.left) : Infinity);

/**
 * The loss a gain made on `base` wins back first: of those made on at least
 * as much money, the one made on the least; with none, the one made on the
 * most. So each account's gains go to its own losses, in any order.
 */
function nextLoss(lost: readonly Loss[], base: number): Loss {
  const atLeast = lost.filter((l) => moneyLeft(l) >= base * (1 - EPS));
  const [xs, better] = atLeast.length > 0 ? [atLeast, -1] : [lost, 1];
  return xs.reduce((a, l) => ((moneyLeft(l) - moneyLeft(a)) * better >= 0 ? l : a));
}

/**
 * One result on the index. A loss leaves the share of `base` not lost. A gain
 * goes to the losses not yet won back, then raises the peak. After a loss of
 * everything there is no percentage that wins it back, so none does. A result
 * on no money has no percentage, and is in the dollars only.
 */
function move(c: Curve, pnl: number, base: number): void {
  if (base <= 0 || pnl === 0) return;
  if (pnl < 0) {
    c.lost.push({ left: Math.max(1 + pnl / base, 0), money: -pnl });
    return;
  }
  let gain = pnl;
  let money = base;
  while (c.lost.length > 0) {
    const l = nextLoss(c.lost, money);
    if (l.left <= 0) return;
    const needed = Math.max(l.money, money * (1 / l.left - 1));
    if (gain < needed * (1 - EPS)) {
      l.left += ((1 - l.left) * gain) / needed;
      l.money *= 1 - gain / needed;
      return;
    }
    c.lost.splice(c.lost.indexOf(l), 1);
    gain = Math.max(gain - needed, 0);
    money += needed;
  }
  c.peak *= 1 + gain / money;
}

/** @param days the equity curve by day, in time order */
export function drawdowns(days: readonly Day[]) {
  const curve: Curve = { peak: 1, lost: [] };
  let cum = 0n;
  let peakCum = 0n;
  // before the first day, the starting equity is the peak: the start of the first day
  let peakAt = (days.at(0)?.t ?? DAY) - DAY;
  const underwater: { t: number; pct: number; usd: Micro; stale: boolean }[] = [];
  const episodes: Episode[] = [];
  let open: Episode | null = null;
  for (const d of days) {
    const flows = d.endEquity - d.startEquity - d.pnl;
    const parts: NonNullable<Day["parts"]> = d.parts ?? [
      { pnl: d.pnl, base: d.startEquity + (flows > 0n ? flows : 0n) },
    ];
    /** The last moment of the day the index was at its peak after a result. */
    let reached: number | null = null;
    for (const p of parts) {
      move(curve, Number(p.pnl), Number(p.base));
      cum += p.pnl;
      if (curve.lost.length > 0) continue;
      reached = p.t ?? d.t;
      if (cum > peakCum) peakCum = cum;
    }
    if (reached !== null || curve.lost.length === 0) {
      if (open) {
        open.recoveredAt = d.t;
        open.lengthDays = Math.round((d.t - open.peakAt) / DAY);
        open.daysToRecover = Math.round((d.t - open.troughAt) / DAY);
        episodes.push(open);
        open = null;
      }
      peakAt = curve.lost.length === 0 ? d.t : (reached ?? d.t);
    }
    if (curve.lost.length > 0) {
      const pct = r6(below(curve));
      const usd = cum - peakCum;
      open ??= {
        peakAt,
        troughAt: d.t,
        recoveredAt: null,
        depthPct: 0,
        depthUsd: 0n,
        lengthDays: 0,
        daysToRecover: null,
      };
      if (pct < open.depthPct) {
        open.depthPct = pct;
        open.troughAt = d.t;
      }
      if (usd < open.depthUsd) open.depthUsd = usd;
    }
    underwater.push({
      t: d.t,
      pct: r6(below(curve)),
      usd: cum - peakCum < 0n ? cum - peakCum : 0n,
      stale: d.stale,
    });
  }
  const last = days.at(-1)?.t ?? 0;
  if (open) episodes.push({ ...open, lengthDays: Math.round((last - open.peakAt) / DAY) });
  const deepest = [...episodes].sort((a, b) => a.depthPct - b.depthPct).at(0) ?? null;
  return {
    current: underwater.at(-1) ?? { t: last, pct: 0, usd: 0n, stale: false },
    max: deepest,
    episodes,
    underwater,
  };
}
export type Drawdowns = ReturnType<typeof drawdowns>;
