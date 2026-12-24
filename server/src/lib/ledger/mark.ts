/**
 * Task 022 — the value of a held position, two ways, as of a time.
 *
 *   mid value   quantity × the mid price
 *   exit value  what selling the position into the bids would return
 *               (Task 012's executable price on the sell side) less the
 *               exit fee (Task 016). The default for risk and capital.
 *
 * When the data is stale, or the market is paused or closed, no current
 * value is given: the mark is flagged stale and shows the last good value
 * with its time. After the venue settles the market (Task 013), the value
 * is the payout. Pure: the prices and the fee are passed in.
 */

import type { LedgerPosition } from "./types.ts";

export interface Quote {
  /** The time of the book the quote was read from. */
  at: number;
  mid: number | null;
  /** Dollars received for selling `filled` contracts into the bids, before fees. */
  proceeds: number | null;
  filled: number;
  /** The exit fee on that sale (Task 016), or null when no fee rule applies. */
  fee: number | null;
}
export interface MarkInput {
  position: LedgerPosition;
  asOf: number;
  /** Task 012's status of the market at as_of. */
  marketStatus: "open" | "paused" | "closed" | "settled" | "unknown";
  stale: boolean;
  staleReasons: string[];
  /** The quote at as_of, when a book exists. */
  quote: Quote | null;
  /** The last quote read while the data was fresh and the market open. */
  lastGood: Quote | null;
  /** What one contract was paid at settlement (Task 013), when the market has settled. */
  payout: number | null;
}
/** For a position with no exit value now: the last one it had, and the most it can be worth. */
export interface LastExit {
  value: number | null;
  atMost: number | null;
}
const r6 = (x: number): number => Math.round(x * 1e6) / 1e6 + 0;

function values(q: Quote, quantity: number) {
  const whole = q.filled >= quantity;
  return {
    at: q.at,
    midValue: q.mid === null ? null : r6(quantity * q.mid),
    exitValue: q.proceeds === null ? null : r6(q.proceeds - (q.fee ?? 0)),
    /** Whether the bids took the whole position; if not, the exit value covers only part of it. */
    exitComplete: whole,
    exitFee: q.fee,
  };
}

/** @param i the position and what the market data says at as_of */
export function markPosition(i: MarkInput) {
  const q = i.position.quantity;
  const head = { contractId: i.position.contractId, quantity: q, asOf: i.asOf };
  if (i.payout !== null && i.marketStatus === "settled") {
    const v = r6(q * i.payout);
    return {
      ...head,
      basis: "settlement payout" as const,
      stale: false,
      staleReasons: [] as string[],
      current: { at: i.asOf, midValue: v, exitValue: v, exitComplete: true, exitFee: 0 },
      lastGood: null,
    };
  }
  const reasons = [
    ...i.staleReasons,
    ...(i.marketStatus === "open" ? [] : [`the market is ${i.marketStatus}`]),
    ...(i.quote ? [] : ["no order book at as_of"]),
  ];
  const fresh = !i.stale && i.marketStatus === "open" && i.quote !== null;
  return {
    ...head,
    basis: "live market" as const,
    stale: !fresh,
    staleReasons: fresh ? [] : reasons,
    /** Null when stale: a stale value is never presented as current. */
    current: fresh && i.quote ? values(i.quote, q) : null,
    lastGood: fresh || !i.lastGood ? null : values(i.lastGood, q),
  };
}
export type Mark = ReturnType<typeof markPosition>;

/**
 * The key of one account's mark for one contract. Two accounts may hold
 * the same contract in different quantities, and the exit value depends on
 * the quantity, so a contract id alone does not say whose mark it is. The
 * type is branded: looking a mark up by a plain contract id does not compile.
 */
export type MarkKey = string & { readonly __markKey: true };
export const markKey = (accountId: string, contractId: string): MarkKey =>
  JSON.stringify([accountId, contractId]) as MarkKey;

/**
 * The value to use for capital and risk: the exit value when current,
 * otherwise the last good exit value, flagged.
 */
export function riskValue(m: Mark): { value: number | null; stale: boolean; at: number | null } {
  if (m.current) return { value: m.current.exitValue, stale: false, at: m.current.at };
  return { value: m.lastGood?.exitValue ?? null, stale: true, at: m.lastGood?.at ?? null };
}
