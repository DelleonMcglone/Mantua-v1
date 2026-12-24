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
 *       those dollars. Each account's gains go to its own losses first,
 *       the latest one first (`nextLoss`). And with no more P&L than it had
 *       before, a drawdown is never smaller than it was then (`path`). So the size of
 *       the account never makes a recovery.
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
   * was made on, whose it is and the end of its piece of the day. They add up
   * to `pnl` and the change in what positions carried at cost are worth
   * (`uncounted`, Task 023). Without them the day is one part, on its starting
   * equity and any money added.
   */
  parts?: readonly { pnl: Micro; base: Micro; by?: Source; t?: number }[];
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

/** Whose result a part is: the accounts in use together, or one account a reset archived. */
export interface Source {
  accounts: readonly string[];
  archived: boolean;
}
/** A loss not yet won back: the share of the index it left (0 to 1), and the money still to win. */
interface Loss extends Source {
  left: number;
  money: number;
}
/** What the index stood at, against its peak, before and after a loss, and how much of the loss is still to win. */
interface Step {
  before: number;
  after: number;
  all: number;
  money: number;
}
/**
 * The index's peak, and the losses since, oldest first. The index is the peak
 * times what each loss left.
 *
 * `path` is the way down as it was shown, by P&L alone: a gain of any account
 * climbs back up it dollar for dollar. Once an archived account has a result
 * beside the accounts in use (`apart`), the index stands no higher than the
 * path does. Before that every result is of the same money, and the losses
 * themselves say as much.
 */
interface Curve {
  peak: number;
  lost: Loss[];
  path: Step[];
  apart: boolean;
}
const newCurve = (): Curve => ({ peak: 1, lost: [], path: [], apart: false });
const left = (xs: readonly Loss[]): number => xs.reduce((a, l) => a * l.left, 1);
function onPath(path: readonly Step[]): number {
  const s = path.at(-1);
  if (!s) return 1;
  return s.all === 0 ? s.after : s.after + (s.before - s.after) * (1 - s.money / s.all);
}
/** What the index stands at, as a share of its peak. */
const level = (c: Curve): number =>
  c.apart ? Math.min(left(c.lost), onPath(c.path)) : left(c.lost);
const IN_USE: Source = { accounts: [], archived: false };
/** Rounding that is not a difference: a billionth. */
const EPS = 1e-9;

const shares = (a: Source, b: Source): boolean => a.accounts.some((x) => b.accounts.includes(x));
/** Whether both are results of one account while it was archived. */
const sameArchived = (a: Source, b: Source): boolean => a.archived && b.archived && shares(a, b);

/**
 * The loss a gain wins back first: the latest of its own source. For the
 * accounts in use that is any loss made in use, whatever the sizes were; for
 * an archived account its losses since the reset, then those from when it was
 * in use. With none of its own, the latest of all.
 */
function nextLoss(lost: readonly Loss[], by: Source): Loss {
  const own = by.archived
    ? (lost.findLast((l) => sameArchived(l, by)) ?? lost.findLast((l) => shares(l, by)))
    : lost.findLast((l) => !l.archived);
  return own ?? lost[lost.length - 1];
}

/** A loss is one more step down the path, from where the index stood to where it stands. */
function stepDown(c: Curve, before: number, loss: Loss): void {
  const last = c.path.at(-1);
  if (last) Object.assign(last, { after: before, all: last.money });
  else c.path.push({ before, after: before, all: 0, money: 0 });
  const after = Math.min(before * loss.left, left(c.lost));
  c.path.push({ before, after, all: loss.money, money: loss.money });
}
/** A gain climbs back up it. */
function climb(path: Step[], gain: number): void {
  const least = gain * EPS;
  for (let s = path.at(-1); s && gain > least; s = path.at(-1)) {
    if (gain < s.money * (1 - EPS)) {
      s.money -= gain;
      return;
    }
    gain -= s.money;
    path.pop();
  }
}

/**
 * One result on the index. A loss leaves the share of `base` not lost. A gain
 * goes to the losses not yet won back, then raises the peak. An archived
 * account takes no money in, so its own losses since the reset need their
 * dollars and nothing more. After any other loss of everything there is no
 * percentage that wins it back, so none does. A result on no money has no
 * percentage, and is in the dollars only.
 */
function move(c: Curve, pnl: number, base: number, by: Source): void {
  if (base <= 0 || pnl === 0) return;
  c.apart ||= by.archived;
  if (pnl < 0) {
    const before = level(c);
    const loss = { ...by, left: Math.max(1 + pnl / base, 0), money: -pnl };
    c.lost.push(loss);
    stepDown(c, before, loss);
    return;
  }
  climb(c.path, pnl);
  let gain = pnl;
  let money = base;
  while (c.lost.length > 0) {
    const l = nextLoss(c.lost, by);
    const dollars = sameArchived(l, by);
    if (l.left <= 0 && !dollars) return;
    const needed = dollars ? l.money : Math.max(l.money, money * (1 / l.left - 1));
    if (gain < needed * (1 - EPS)) {
      l.left += ((1 - l.left) * gain) / needed;
      l.money *= 1 - gain / needed;
      return;
    }
    c.lost.splice(c.lost.indexOf(l), 1);
    gain = Math.max(gain - needed, 0);
    money += needed;
  }
  c.path = [];
  c.apart = false;
  c.peak *= 1 + gain / money;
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
    const parts: NonNullable<Day["parts"]> = d.parts ?? [
      { pnl: d.pnl, base: d.startEquity + (flows > 0n ? flows : 0n) },
    ];
    /** The last moment of the day the index was at its peak after a result. */
    let reached: number | null = null;
    for (const p of parts) {
      move(curve, Number(p.pnl), Number(p.base), p.by ?? IN_USE);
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
      const pct = r6(level(curve) - 1);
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
      pct: r6(level(curve) - 1),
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
