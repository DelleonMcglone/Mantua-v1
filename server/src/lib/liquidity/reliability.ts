/**
 * Task 017 — how reliable displayed depth is, from stored top-of-book
 * changes (best price and size on each side) and trades.
 *
 *  - Resilience: one event per buy (a trade at or above the best ask)
 *    that took ask depth, never more than the trade's own size. After a
 *    sizeable buy the price usually moves and depth re-forms at the new
 *    best price, so depth and price are read separately at the END of the
 *    window:
 *      refill share   the best ask's size then over its size before the
 *                     buy, at whatever price the best ask now is;
 *      price move     the best ask then minus the best ask before;
 *      same-price     the share of the taken depth back at the old price
 *                     (reported; near zero when prices move, so it is not
 *                     the label's test).
 *    For buys that dented the best ask (left it under REFILL_LEVEL of its
 *    size), whether and when it returned to that level and stayed.
 *  - Quote stability: when ask size appears (size grows at the best ask,
 *    or a better ask arrives), whether at least half of it is gone at the
 *    END of SOON_MS with no buy to explain it: the fragile share. And how
 *    often a trade is preceded, within PULL_MS, by ask size being
 *    withdrawn.
 * Both are judged at the end of their window, not at the first dip: market
 * makers cancel and replace quotes within milliseconds, and the feed
 * stores each step, so a first-dip rule counts ordinary refreshing as
 * vanished depth (measured on a recorded feed, 2026-11-22: a third of the
 * depth so flagged was back within the window, and "taken" events
 * outnumbered trades).
 * Capacity discounts depth by the fragile share (`capacity.ts`). Tops and
 * trades must be ascending by t: lookups are binary searches
 * (`venue-data/by-time.ts`), so a week of the venue stays near-linear.
 * Pure.
 */

import { between, firstAtOrAfter, lastAtOrBefore } from "../venue-data/by-time.ts";

export interface SizedTop {
  t: number;
  ask: number | null;
  askSize: number | null;
  /** The best bid, when known: lets a caller keep only events at one liquidity level. */
  bid?: number | null;
}
/** Keeps an event by the state of the book it happened on (e.g. one liquidity level). */
export type EventFilter = (state: SizedTop) => boolean;
export interface Trade {
  t: number;
  price: number;
  size: number;
}

export const REFILL_LEVEL = 0.8;
export const RECOVERY_WINDOW_MS = 5 * 60_000;
export const SOON_MS = 30_000;
export const PULL_MS = 5_000;
const TRADE_MATCH_MS = 2_000;
const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? 0) : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
};
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
/** A trade within TRADE_MATCH_MS of t, either side. */
const tradedNear = (trades: readonly Trade[], t: number): boolean =>
  (trades[firstAtOrAfter(trades, t - TRADE_MATCH_MS)]?.t ?? Infinity) <= t + TRADE_MATCH_MS;
const sizeAt = (x: SizedTop, price: number): number =>
  x.ask !== null && x.ask <= price + 1e-9 ? (x.askSize ?? 0) : 0;
/** The state in force at time t: the last change at or before it. */
const stateAt = (tops: readonly SizedTop[], t: number): SizedTop | undefined =>
  lastAtOrBefore(tops, t);

/**
 * @param tops one contract's top-of-book changes, ascending
 * @param trades its trades, ascending
 * @param endT the end of the observation (as_of): windows running past it are not counted
 * @param only keeps an event by the book state it happened on; all events when omitted
 */
export function resilience(
  tops: readonly SizedTop[],
  trades: readonly Trade[],
  endT: number,
  only?: EventFilter,
) {
  const times: number[] = [];
  const shares: number[] = [];
  const samePrice: number[] = [];
  const moves: number[] = [];
  let events = 0;
  let dented = 0;
  let recovered = 0;
  /** The best ask's size, at whatever price the best ask is. */
  const best = (x: SizedTop | undefined): number => (x && x.ask !== null ? (x.askSize ?? 0) : 0);
  for (const tr of trades) {
    if (tr.t + RECOVERY_WINDOW_MS > endT) continue;
    const before = stateAt(tops, tr.t - TRADE_MATCH_MS);
    if (!before || before.ask === null || before.askSize === null) continue;
    if (only && !only(before)) continue;
    // a buy lifts the ask: a trade under the best ask took bids, not this depth
    if (tr.price < before.ask - 1e-9) continue;
    const price = before.ask;
    const pre = before.askSize;
    const after = stateAt(tops, tr.t + TRADE_MATCH_MS);
    // one event per trade, and never more depth than the trade's own size
    const taken = Math.min(pre - (after ? sizeAt(after, price) : 0), tr.size);
    if (taken <= 0) continue;
    events += 1;
    const end = stateAt(tops, tr.t + RECOVERY_WINDOW_MS);
    // depth back: the best ask's size at the window's end, wherever the price now is
    shares.push(Math.min(best(end) / pre, 1));
    samePrice.push(
      Math.min(Math.max((end ? sizeAt(end, price) : 0) - (pre - taken), 0) / taken, 1),
    );
    if (end && end.ask !== null) moves.push(end.ask - price);
    // a trade that leaves the best ask at or above REFILL_LEVEL never dented it: nothing to recover
    const level = REFILL_LEVEL * pre;
    if (best(after) >= level) continue;
    dented += 1;
    if (best(end) >= level) {
      recovered += 1;
      // the start of the stretch at or above the level that lasts to the window's end
      const window = between(tops, tr.t, tr.t + RECOVERY_WINDOW_MS);
      const lastBelow = window.filter((x) => best(x) < level).at(-1);
      const from = lastBelow ? window.find((x) => x.t > lastBelow.t) : window.at(0);
      times.push(from ? from.t - tr.t : 0);
    }
  }
  const med = (xs: number[]) => (xs.length ? r4(median(xs) ?? 0) : null);
  return {
    events,
    /** Buys that left the best ask under REFILL_LEVEL of its size: recovery is measured on these. */
    dentedEvents: dented,
    medianRecoveryMs: median(times),
    recoveredWithinWindow: dented ? r4(recovered / dented) : null,
    /** The best ask's size at the window's end over its size before the buy (capped at 1), at whatever price. */
    refillShare: med(shares),
    /** The share of the taken depth back at the old price or better. */
    samePriceRefillShare: med(samePrice),
    /** The best ask at the window's end minus the best ask before the buy: the lasting price move. */
    medianPriceMove: med(moves),
  };
}

/**
 * @param tops one contract's top-of-book changes, ascending
 * @param trades its trades, ascending
 * @param endT the end of the observation (as_of): windows running past it are not counted
 * @param only keeps an event by the book state it happened on; all events when omitted
 */
export function quoteStability(
  tops: readonly SizedTop[],
  trades: readonly Trade[],
  endT: number,
  only?: EventFilter,
) {
  let appeared = 0;
  let fragile = 0;
  const pulls: { t: number }[] = [];
  for (let i = 1; i < tops.length; i++) {
    const [a, b] = [tops.at(i - 1), tops.at(i)];
    if (!a || !b || b.ask === null || b.askSize === null) continue;
    const price = b.ask;
    const better = a.ask === null || price < a.ask - 1e-9;
    const same = a.ask !== null && Math.abs(price - a.ask) < 1e-9;
    const added = better ? b.askSize : same ? b.askSize - (a.askSize ?? 0) : 0;
    if (added > 0) {
      if (b.t + SOON_MS > endT || (only && !only(b))) continue;
      appeared += 1;
      // judged at the end of the window: a quote cancelled and replaced in between is still there
      const end = stateAt(tops, b.t + SOON_MS);
      const gone = (end ? sizeAt(end, price) : 0) <= b.askSize - added / 2;
      const bought = between(trades, b.t - TRADE_MATCH_MS, b.t + SOON_MS + TRADE_MATCH_MS).some(
        (x) => x.price >= price - 1e-9,
      );
      if (gone && !bought) fragile += 1;
    } else if (
      !tradedNear(trades, b.t) &&
      (price > (a.ask ?? 0) + 1e-9 || (same && b.askSize < (a.askSize ?? 0)))
    )
      pulls.push({ t: b.t });
  }
  // pulls are ascending (tops are): the first one at or after x.t − PULL_MS decides
  const pulled = trades.filter(
    (x) => (pulls[firstAtOrAfter(pulls, x.t - PULL_MS)]?.t ?? Infinity) < x.t - TRADE_MATCH_MS,
  ).length;
  return {
    appearances: appeared,
    fragileShare: appeared ? r4(fragile / appeared) : null,
    trades: trades.length,
    pulledBeforeTrade: trades.length ? r4(pulled / trades.length) : null,
  };
}
