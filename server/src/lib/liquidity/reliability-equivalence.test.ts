import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { quoteStability, resilience } from "./reliability.ts";
import { makerFillProbability } from "../costs/fill-prob.ts";
import type { TopRow } from "../uncertainty/price.ts";

/**
 * The binary-search measures (2026-11-24) return exactly what the
 * filter-scan versions did. The reference functions below are the
 * previous implementations, copied verbatim, and both are run on seeded
 * random histories with repeated times, missing sides and level filters.
 */

// ---- reference: liquidity/reliability.ts before 2026-11-24 ----
interface SizedTop {
  t: number;
  ask: number | null;
  askSize: number | null;
  /** The best bid, when known: lets a caller keep only events at one liquidity level. */
  bid?: number | null;
}
/** Keeps an event by the state of the book it happened on (e.g. one liquidity level). */
type EventFilter = (state: SizedTop) => boolean;
interface Trade {
  t: number;
  price: number;
  size: number;
}

const REFILL_LEVEL = 0.8;
const RECOVERY_WINDOW_MS = 5 * 60_000;
const SOON_MS = 30_000;
const PULL_MS = 5_000;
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
const sizeAt = (x: SizedTop, price: number): number =>
  x.ask !== null && x.ask <= price + 1e-9 ? (x.askSize ?? 0) : 0;
/** The state in force at time t: the last change at or before it. */
const stateAt = (tops: readonly SizedTop[], t: number): SizedTop | undefined =>
  tops.filter((x) => x.t <= t).at(-1);

/**
 * @param tops one contract's top-of-book changes, ascending
 * @param trades its trades, ascending
 * @param endT the end of the observation (as_of): windows running past it are not counted
 * @param only keeps an event by the book state it happened on; all events when omitted
 */
function refResilience(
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
      const window = tops.filter((x) => x.t > tr.t && x.t <= tr.t + RECOVERY_WINDOW_MS);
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
function refQuoteStability(
  tops: readonly SizedTop[],
  trades: readonly Trade[],
  endT: number,
  only?: EventFilter,
) {
  let appeared = 0;
  let fragile = 0;
  const pulls: number[] = [];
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
      const bought = trades.some(
        (x) =>
          x.t > b.t - TRADE_MATCH_MS &&
          x.t <= b.t + SOON_MS + TRADE_MATCH_MS &&
          x.price >= price - 1e-9,
      );
      if (gone && !bought) fragile += 1;
    } else if (
      !tradedNear(trades, b.t) &&
      (price > (a.ask ?? 0) + 1e-9 || (same && b.askSize < (a.askSize ?? 0)))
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

// ---- reference: costs/fill-prob.ts before 2026-11-24 ----
const REF_MAKER_HORIZON_MS = 60 * 60_000;

/**
 * @param series each contract's stored top-of-book changes, ascending
 * @param horizonMs how long the order rests
 * @returns the filled share and the windows measured
 */
function refMakerFill(
  series: readonly (readonly TopRow[])[],
  horizonMs: number = REF_MAKER_HORIZON_MS,
): { probability: number; pairs: number } {
  let filled = 0;
  let pairs = 0;
  for (const rows of series) {
    const first = rows.at(0);
    const last = rows.at(-1);
    if (!first || !last) continue;
    for (let t = first.t; t + horizonMs <= last.t; t += horizonMs) {
      const start = rows.filter((r) => r.t <= t).at(-1);
      if (!start || start.bid === null) continue;
      const bid = start.bid;
      pairs += 1;
      if (
        rows.some((r) => r.t > t && r.t <= t + horizonMs && r.ask !== null && r.ask <= bid + 1e-9)
      )
        filled += 1;
    }
  }
  return { probability: pairs ? filled / pairs : 0, pairs };
}

// ---- seeded histories ----
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const PRICES = [0.45, 0.48, 0.5, 0.51, 0.52, 0.55];
function history(seed: number) {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const tops: (SizedTop & { bid: number | null })[] = [];
  const trades: Trade[] = [];
  let t = Math.floor(r() * 10_000);
  const n = 20 + Math.floor(r() * 400);
  for (let i = 0; i < n; i++) {
    // repeated times on purpose: ties must resolve as the scans did
    t += r() < 0.15 ? 0 : Math.floor(r() * (r() < 0.5 ? 3_000 : 90_000));
    const ask = r() < 0.08 ? null : pick(PRICES);
    tops.push({
      t,
      ask,
      askSize: r() < 0.05 ? null : Math.floor(r() * 1_000),
      bid: ask === null || r() < 0.1 ? null : ask - pick([0.01, 0.02, 0.05]),
    });
    if (r() < 0.35) {
      const k = 1 + Math.floor(r() * 3);
      for (let j = 0; j < k; j++)
        trades.push({
          t: t + Math.floor(r() * 4_000) - 1_000,
          price: pick(PRICES),
          size: Math.floor(r() * 600),
        });
    }
  }
  trades.sort((a, b) => a.t - b.t);
  const endT = t - Math.floor(r() * 600_000);
  return { tops, trades, endT };
}
const tight = (s: SizedTop) => s.ask !== null && (s.bid ?? -1) >= s.ask - 0.01 - 1e-9;

void describe("binary-search liquidity measures equal the filter scans (2026-11-24)", () => {
  void it("resilience and quote stability, 400 seeded histories, with and without a level filter", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const { tops, trades, endT } = history(seed);
      for (const only of [undefined, tight]) {
        assert.deepEqual(
          resilience(tops, trades, endT, only),
          refResilience(tops, trades, endT, only),
          `resilience, seed ${String(seed)}`,
        );
        assert.deepEqual(
          quoteStability(tops, trades, endT, only),
          refQuoteStability(tops, trades, endT, only),
          `quote stability, seed ${String(seed)}`,
        );
      }
    }
  });
  void it("maker fill probability, 400 seeded series at three horizons", () => {
    for (let seed = 1; seed <= 400; seed++) {
      const rows: TopRow[] = history(seed).tops.map((x) => ({ t: x.t, bid: x.bid, ask: x.ask }));
      const series = [rows, rows.slice(0, Math.floor(rows.length / 2)), []];
      for (const h of [60_000, 300_000, 3_600_000])
        assert.deepEqual(
          makerFillProbability(series, h),
          refMakerFill(series, h),
          `maker fill, seed ${String(seed)}, horizon ${String(h)}`,
        );
    }
  });
});
