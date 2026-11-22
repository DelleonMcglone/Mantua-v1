/**
 * Task 017 — how reliable displayed depth is, from stored top-of-book
 * changes (best price and size on each side) and trades.
 *
 *  - Resilience: after a buy takes ask depth (the best ask's size drops
 *    with a trade), how fast the size at that price or better returns to
 *    REFILL_LEVEL of what it was, and how much of the taken depth comes
 *    back within the window.
 *  - Quote stability: when ask size appears (size grows at the best ask,
 *    or a better ask arrives), how often at least half of it is withdrawn
 *    within SOON_MS with no trade to explain it: the fragile share. And
 *    how often a trade is preceded, within PULL_MS, by ask size being
 *    withdrawn.
 * Capacity discounts depth by the fragile share (`capacity.ts`). Pure.
 */

export interface SizedTop {
  t: number;
  ask: number | null;
  askSize: number | null;
}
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
const tradedNear = (trades: readonly Trade[], t: number): boolean =>
  trades.some((x) => x.t <= t + TRADE_MATCH_MS && x.t >= t - TRADE_MATCH_MS);

/**
 * @param tops one contract's top-of-book changes, ascending
 * @param trades its trades, ascending
 */
export function resilience(tops: readonly SizedTop[], trades: readonly Trade[]) {
  const times: number[] = [];
  const shares: number[] = [];
  let events = 0;
  for (let i = 1; i < tops.length; i++) {
    const [a, b] = [tops.at(i - 1), tops.at(i)];
    if (!a || !b || a.ask === null || a.askSize === null || !tradedNear(trades, b.t)) continue;
    const after = b.ask !== null && b.ask <= a.ask + 1e-9 ? (b.askSize ?? 0) : 0;
    const taken = a.askSize - after;
    if (taken <= 0) continue;
    events += 1;
    const window = tops.filter((x) => x.t > b.t && x.t <= b.t + RECOVERY_WINDOW_MS);
    const sizeAt = (x: SizedTop) =>
      x.ask !== null && x.ask <= (a.ask ?? 0) + 1e-9 ? (x.askSize ?? 0) : 0;
    const back = window.find((x) => sizeAt(x) >= REFILL_LEVEL * (a.askSize ?? 0));
    if (back) times.push(back.t - b.t);
    shares.push(Math.min(Math.max(Math.max(after, ...window.map(sizeAt)) - after, 0) / taken, 1));
  }
  return {
    events,
    medianRecoveryMs: median(times),
    recoveredWithinWindow: events ? r4(times.length / events) : null,
    refillShare: shares.length ? r4(median(shares) ?? 0) : null,
  };
}

/**
 * @param tops one contract's top-of-book changes, ascending
 * @param trades its trades, ascending
 */
export function quoteStability(tops: readonly SizedTop[], trades: readonly Trade[]) {
  let appeared = 0;
  let fragile = 0;
  const pulls: number[] = [];
  for (let i = 1; i < tops.length; i++) {
    const [a, b] = [tops.at(i - 1), tops.at(i)];
    if (!a || !b || b.ask === null || b.askSize === null) continue;
    const better = a.ask === null || b.ask < a.ask - 1e-9;
    const same = a.ask !== null && Math.abs(b.ask - a.ask) < 1e-9;
    const added = better ? b.askSize : same ? b.askSize - (a.askSize ?? 0) : 0;
    if (added > 0) {
      appeared += 1;
      const gone = tops.find(
        (x) =>
          x.t > b.t &&
          x.t <= b.t + SOON_MS &&
          !tradedNear(trades, x.t) &&
          (x.ask === null ||
            x.ask > (b.ask ?? 0) + 1e-9 ||
            (x.askSize ?? 0) <= (b.askSize ?? 0) - added / 2),
      );
      if (gone) fragile += 1;
    } else if (
      !tradedNear(trades, b.t) &&
      (b.ask > (a.ask ?? 0) + 1e-9 || (same && b.askSize < (a.askSize ?? 0)))
    )
      pulls.push(b.t);
  }
  const pulled = trades.filter((x) =>
    pulls.some((p) => p < x.t - TRADE_MATCH_MS && p >= x.t - PULL_MS),
  ).length;
  return {
    appearances: appeared,
    fragileShare: appeared ? r4(fragile / appeared) : null,
    trades: trades.length,
    pulledBeforeTrade: trades.length ? r4(pulled / trades.length) : null,
  };
}
