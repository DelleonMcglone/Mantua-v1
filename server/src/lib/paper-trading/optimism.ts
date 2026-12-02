/**
 * Task 027 — the optimism check: was a replayed paper fill better than
 * what the book and trades show happened shortly after? Per fill, the
 * paper advantage per contract (positive: the paper fill was better than
 * the evidence supports):
 *
 *   - A taker fill: the same size walked on the first book stored at or
 *     after the fill plus the horizon, less the paper price (a buy; the
 *     reverse for a sell). Persistent advantage means the book was moving
 *     away faster than the latency allows for.
 *   - A resting fill: supported when trades through the limit, or at it
 *     beyond the queue that was ahead, add up to the fill by the horizon;
 *     its advantage is then zero. Unsupported, it is what taking the other
 *     side at the horizon would have cost over the limit: the price moved
 *     away before a real resting order would have filled.
 *
 * Reported by order type, venue, size and liquidity label. A verdict needs
 * the settings' minimum of fills; "optimistic" is a proposal to make the
 * settings more conservative (a new version), never a change. Pure.
 */

import { num, ZERO, type Micro } from "../pnl/dec.ts";
import { bestAsk, bestBid, takenQuantity, walk, type ExactBook } from "./book.ts";
import { emptyImpact } from "./impact.ts";
import type { SimSettings } from "./settings.ts";

export interface FillEvidence {
  kind: "market" | "limit_cross" | "resting";
  venue: string;
  label: string;
  contractId: string;
  side: "buy" | "sell";
  price: Micro;
  quantity: Micro;
  at: number;
  /** Contracts displayed at the limit when the order began resting. */
  queueAhead: Micro | null;
  /** The first book stored at or after `at` + the horizon. */
  laterBook: ExactBook | null;
  /** Trades from when the order began resting to `at` + the horizon. */
  trades: { price: Micro; size: Micro | null }[];
}

export const sizeBucket = (q: Micro): string =>
  q <= 10_000_000n
    ? "≤10"
    : q <= 100_000_000n
      ? "10–100"
      : q <= 1_000_000_000n
        ? "100–1000"
        : ">1000";

/** @returns the paper advantage per contract, whether a resting fill was supported, or null with no evidence */
export function advantage(
  e: FillEvidence,
): { perContract: Micro; supported: boolean | null } | null {
  const sign = e.side === "buy" ? 1n : -1n;
  if (e.kind !== "resting") {
    if (!e.laterBook) return null;
    const ts = walk(e.laterBook, e.side, e.quantity, null, emptyImpact(0), e.contractId, e.at);
    if (takenQuantity(ts) < e.quantity) return null;
    // Σ quantity × price over the quantity, both in millionths: the average price in millionths
    const avg = ts.reduce((a, x) => a + x.quantity * x.price, 0n) / e.quantity;
    return { perContract: sign * (avg - e.price), supported: null };
  }
  const through = e.trades.filter((t) => t.size !== null && sign * (e.price - t.price) > ZERO);
  const atLimit = e.trades.filter((t) => t.size !== null && t.price === e.price);
  const vol = (ts: typeof e.trades) => ts.reduce((a, t) => a + (t.size ?? ZERO), ZERO);
  const beyondQueue = vol(atLimit) - (e.queueAhead ?? ZERO);
  if (vol(through) + (beyondQueue > ZERO ? beyondQueue : ZERO) >= e.quantity)
    return { perContract: ZERO, supported: true };
  const other = e.laterBook
    ? e.side === "buy"
      ? bestAsk(e.laterBook)
      : bestBid(e.laterBook)
    : null;
  if (other === null) return { perContract: ZERO, supported: false };
  return { perContract: sign * (other - e.price), supported: false };
}

export interface OptimismRow {
  group: string;
  fills: number;
  withEvidence: number;
  meanAdvantagePerContract: number | null;
  restingUnsupported: number;
}

/** @param fills the replayed fills with their evidence @param s the settings the replay used */
export function optimismCheck(fills: readonly FillEvidence[], s: SimSettings) {
  const scored = fills.map((e) => ({ e, a: advantage(e) }));
  const row = (group: string, xs: typeof scored): OptimismRow => {
    const ev = xs.filter((x) => x.a !== null);
    const total = ev.reduce((a, x) => a + (x.a?.perContract ?? ZERO), ZERO);
    return {
      group,
      fills: xs.length,
      withEvidence: ev.length,
      meanAdvantagePerContract: ev.length ? num(total / BigInt(ev.length)) : null,
      restingUnsupported: xs.filter((x) => x.a?.supported === false).length,
    };
  };
  const by = (name: string, key: (e: FillEvidence) => string) => {
    const keys = [...new Set(scored.map((x) => key(x.e)))].sort();
    return keys.map((k) =>
      row(
        `${name}: ${k}`,
        scored.filter((x) => key(x.e) === k),
      ),
    );
  };
  const all = row("all", scored);
  const verdict =
    all.withEvidence < s.optimismMinFills
      ? `too few fills with evidence (${String(all.withEvidence)} of the ${String(s.optimismMinFills)} needed)`
      : (all.meanAdvantagePerContract ?? 0) > s.optimismThresholdPerContract
        ? "optimistic: propose a more conservative settings version (a longer latency, a smaller at-limit share or a longer impact window)"
        : "not optimistic at the threshold";
  return {
    all,
    verdict,
    rows: [
      ...by("order type", (e) => e.kind),
      ...by("venue", (e) => e.venue),
      ...by("size", (e) => sizeBucket(e.quantity)),
      ...by("liquidity", (e) => e.label),
    ],
  };
}
export type OptimismReport = ReturnType<typeof optimismCheck>;
