/**
 * Task 025 — hand-computed trades for tests. Anonymized.
 *
 * A1: 100 contracts bought at 0.50 against a decision mid of 0.48, with a
 *     predicted effective price of 0.512 and net EV 0.04 per contract;
 *     sold at 0.70. Task 023 gives: trading result 22 (70 − (50 − 2)),
 *     fees 0.9, execution 2, realized 19.1.
 */

import { micro } from "../pnl/dec.ts";
import { parts } from "../pnl/parts.ts";
import type { EntryCall, Trade } from "./types.ts";

export const call = (over: Partial<EntryCall> = {}): EntryCall => ({
  callId: 7,
  call: "Actionable",
  kind: "call",
  asOf: Date.parse("2026-11-26T18:00:00Z"),
  netEvPerContract: 0.04,
  netEvInterval: [0.015, 0.065],
  averagePrice: 0.5,
  effectivePrice: 0.512,
  mid: 0.48,
  payoutProbability: 0.56,
  recommendedContracts: 100,
  bindingLimit: "sized by fractional Kelly",
  liquidity: "deep",
  robustness: "robust",
  signal: "synthesis@v9",
  breachedLimits: false,
  ...over,
});

/**
 * @param o the trade's numbers: quantity, what it was closed for, its cost, fees and execution
 * @param over anything else
 */
export function trade(
  o: { q: number; proceeds: number; cost: number; fees: number; execution: number },
  over: Partial<Trade> = {},
): Trade {
  return {
    id: "paper-1:c1:1:2",
    accountType: "paper",
    accountId: "paper-1",
    venue: "polymarket",
    currency: "USD",
    contractId: "c1",
    gameId: "g1",
    team: "nfl:BUF",
    week: "2026 week 13",
    season: "2026",
    kind: "close",
    closedAt: Date.parse("2026-11-29T20:00:00Z"),
    openedAt: Date.parse("2026-11-26T18:00:00Z"),
    quantity: micro(o.q),
    proceeds: micro(o.proceeds),
    parts: parts(micro(o.proceeds), micro(o.cost), micro(o.fees), micro(o.execution)),
    eventIds: [1, 2],
    entry: call(),
    wait: null,
    thesis: null,
    closingPrice: 0.55,
    closingConsensus: 0.54,
    ...over,
  };
}
export const A1 = trade({ q: 100, proceeds: 70, cost: 50, fees: 0.9, execution: 2 });
