/**
 * Task 023 — a hand-computed account for tests. Anonymized: no real
 * account, address or venue record appears here.
 *
 *   deposit 1000
 *   c1: buy 100 @ 0.50 (fee 0.50), linked to call 7 whose decision-time
 *       mid was 0.48; sell 40 @ 0.70 (fee 0.20)
 *   c2: buy 50 @ 0.40, not linked to any call
 *
 * Marks at the end: c1 mid 0.72, exit 42 less a 0.60 fee; c2 mid 0.45,
 * exit 21.75 less a 0.25 fee.
 */

import { buy, ev, fee, HOUR, PAPER, sell, T0 } from "../ledger/ledger-fake.ts";
import { markKey, type Mark } from "../ledger/mark.ts";
import type { LedgerEvent } from "../ledger/types.ts";
import type { AccountInput } from "./account-pnl.ts";

export const END = T0 + 2_000 * HOUR;
export const dep = ev({ type: "deposit", amount: 1000, venueTime: T0 + HOUR });
export const b1 = buy("c1", 100, 0.5, { venueTime: T0 + 2 * HOUR, links: { callId: 7 } });
export const f1 = fee("c1", "buy", -0.5, { venueTime: T0 + 2 * HOUR });
export const s1 = sell("c1", 40, 0.7, { venueTime: T0 + 30 * HOUR });
export const f2 = fee("c1", "sell", -0.2, { venueTime: T0 + 30 * HOUR });
export const b2 = buy("c2", 50, 0.4, { venueTime: T0 + 31 * HOUR });
export const EVENTS: LedgerEvent[] = [dep, b1, f1, s1, f2, b2];
export const MIDS = new Map([[7, 0.48]]);

/** A mark with a current value, or (stale) only a last good one. */
export function mark(
  contractId: string,
  quantity: number,
  midValue: number,
  exitValue: number,
  exitFee: number,
  stale = false,
): Mark {
  const value = { at: END - HOUR, midValue, exitValue, exitComplete: true, exitFee };
  return {
    contractId,
    quantity,
    asOf: END,
    basis: "live market",
    stale,
    staleReasons: stale ? ["feed_not_confirmed"] : [],
    current: stale ? null : value,
    lastGood: stale ? value : null,
  };
}
export const MARKS = new Map([
  [markKey(PAPER.id, "c1"), mark("c1", 60, 43.2, 41.4, 0.6)],
  [markKey(PAPER.id, "c2"), mark("c2", 50, 22.5, 21.5, 0.25)],
]);

/** The account's input at a time, with the marks and settings given. */
export const input = (over: Partial<AccountInput> = {}): AccountInput => ({
  account: PAPER,
  events: EVENTS,
  asOf: END,
  method: "fifo",
  marks: MARKS,
  pending: new Set(),
  expectedPayout: new Map(),
  decisionMid: MIDS,
  ...over,
});
