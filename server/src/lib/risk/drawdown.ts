/**
 * Task 026 — drawdowns from the equity curve, so that money moved in or
 * out neither makes nor hides one.
 *
 *   %   from a time-weighted index: each day's return is its P&L ÷ (its
 *       starting equity + any money added that day), and the index is
 *       their running product. Accounts replaced by a reset are measured
 *       on their own money (`series-read.ts`). Drawdown % = index ÷ its running peak − 1.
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
   * The P&L in parts, each with the money it was made on, when an account
   * was replaced by a reset: the parts' returns are multiplied together.
   * They add up to `pnl`. Without them the day is one part.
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

/** @param days the equity curve by day, in time order */
export function drawdowns(days: readonly Day[]) {
  let index = 1;
  let peak = 1;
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
    for (const p of parts) if (p.base > 0n) index *= 1 + Number(p.pnl) / Number(p.base);
    cum += d.pnl;
    if (index >= peak - 1e-12) {
      if (open) {
        open.recoveredAt = d.t;
        open.lengthDays = Math.round((d.t - open.peakAt) / DAY);
        open.daysToRecover = Math.round((d.t - open.troughAt) / DAY);
        episodes.push(open);
        open = null;
      }
      peak = Math.max(peak, index);
      if (cum > peakCum) peakCum = cum;
      peakAt = d.t;
    } else {
      const pct = r6(index / peak - 1);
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
      pct: r6(Math.min(index / peak - 1, 0)),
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
