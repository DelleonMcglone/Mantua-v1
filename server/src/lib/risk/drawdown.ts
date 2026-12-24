/**
 * Task 026 — drawdowns from the equity curve, so that money moved in or
 * out neither makes nor hides one.
 *
 *   %   from a time-weighted index: each part of a day returns its P&L ÷
 *       the money it was made on (`series-read.ts`), and the index is the
 *       running product. Drawdown % = index ÷ its running peak − 1.
 *       A gain wins back a loss no faster, per dollar, than the loss was
 *       taken, the latest loss first. With the same money throughout that
 *       is the running product itself. On less money (after a withdrawal
 *       or a reset to a smaller account) a few dollars are a large
 *       percentage, but they win back only those dollars; on more money
 *       they are a small percentage, and win back that. So the size of
 *       the account never makes a recovery.
 *   $   from cumulative P&L (equity less every deposit, withdrawal,
 *       transfer and adjustment): drawdown $ = cumulative P&L − its
 *       running peak. Exact micro-units.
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
   * was made on. They add up to `pnl`. Without them the day is one part, on
   * its starting equity and any money added.
   */
  parts?: readonly { pnl: Micro; base: Micro }[];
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

/** The index, its peak, and each loss not yet won back: how far the index fell and the money lost. */
interface Curve {
  index: number;
  peak: number;
  lost: { fell: number; money: number }[];
}
const newCurve = (): Curve => ({ index: 1, peak: 1, lost: [] });

/**
 * One result on the index. A loss lowers it by the share of `base` lost. A
 * gain raises it by the share of `base` won, but through each loss not yet
 * won back, latest first, by no more a dollar than that loss lowered it. The
 * index is at its peak when no loss is left.
 */
function move(c: Curve, pnl: number, base: number): void {
  if (base <= 0 || pnl === 0) return;
  if (pnl < 0) {
    const fell = c.index * Math.min(-pnl / base, 1);
    c.index -= fell;
    c.lost.push({ fell, money: -pnl });
    return;
  }
  const own = c.index / base;
  let left = pnl;
  for (let l = c.lost.at(-1); l; l = c.lost.at(-1)) {
    const rate = Math.min(own, l.fell / l.money);
    // everything was lost: no percentage of nothing wins it back
    if (rate <= 0) return;
    const needed = l.fell / rate;
    // to a billionth, so that winning back exactly what was lost is not a hair short
    if (left < needed * (1 - 1e-9)) {
      c.index += left * rate;
      l.fell -= left * rate;
      l.money *= 1 - left / needed;
      return;
    }
    c.index += l.fell;
    left = Math.max(left - needed, 0);
    c.lost.pop();
    if (c.lost.length === 0) c.index = c.peak;
  }
  c.index += left * own;
  c.peak = Math.max(c.peak, c.index);
}

/** @param days the equity curve by day, in time order */
export function drawdowns(days: readonly Day[]) {
  const curve = newCurve();
  let cum = 0n;
  let peakCum = 0n;
  // before the first day, the starting equity is the peak: the start of the first day
  let peakAt = (days.at(0)?.t ?? DAY) - DAY;
  const underwater: { t: number; pct: number; usd: Micro; stale: boolean }[] = [];
  const episodes: Episode[] = [];
  let open: Episode | null = null;
  for (const d of days) {
    const flows = d.endEquity - d.startEquity - d.pnl;
    const parts = d.parts ?? [{ pnl: d.pnl, base: d.startEquity + (flows > 0n ? flows : 0n) }];
    /** Whether the index was at its peak at some moment of the day after its first result. */
    let reached = false;
    for (const p of parts) {
      move(curve, Number(p.pnl), Number(p.base));
      cum += p.pnl;
      if (curve.lost.length > 0) continue;
      reached = true;
      if (cum > peakCum) peakCum = cum;
    }
    if (reached || curve.lost.length === 0) {
      if (open) {
        open.recoveredAt = d.t;
        open.lengthDays = Math.round((d.t - open.peakAt) / DAY);
        open.daysToRecover = Math.round((d.t - open.troughAt) / DAY);
        episodes.push(open);
        open = null;
      }
      peakAt = d.t;
    }
    if (curve.lost.length > 0) {
      const pct = r6(curve.index / curve.peak - 1);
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
      pct: r6(Math.min(curve.index / curve.peak - 1, 0)),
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
