/**
 * Task 023 — the cost figures of one position, for Task 022's position
 * view and everything that reads it (balances, `PortfolioState`, the
 * positions endpoint, the assistant, `/ops/flow`, exposure).
 *
 *   cost basis    what the open lots cost, their buy fees included
 *   average cost  cost basis ÷ the open quantity, to the millionth
 *   realized      every close's proceeds − the cost of the lots it took
 *                 − fees on both sides: the same total the P&L reports
 *
 * These are the lots of `lots.ts` under the owner's lot method, through
 * `positionPnl`: there is one definition of realized P&L and cost basis,
 * so a position shows one figure wherever it appears (Stage 2 gate
 * finding F3-2, 2026-11-23). Exact micro-units; pure.
 */

import type { LedgerEvent } from "../ledger/types.ts";
import { quo, type Micro } from "./dec.ts";
import type { Close, LotMethod } from "./lots.ts";
import { positionPnl } from "./position-pnl.ts";

export interface PositionCost {
  method: LotMethod;
  /** The quantity the open lots hold. */
  quantity: Micro;
  basis: Micro;
  /** Null when nothing is held. */
  averageCost: Micro | null;
  realized: Micro;
  /** How the position was last closed, if it was. */
  lastClose: Close["kind"] | null;
  /** More was closed than held, or a fee had nothing to join: an event is missing. */
  short: boolean;
}

/**
 * @param events one account's events for one contract
 * @param t the time to account at (unix ms)
 * @param method the lot method in force
 */
export function positionCost(
  events: readonly LedgerEvent[],
  t: number,
  method: LotMethod,
): PositionCost {
  const p = positionPnl({
    events,
    asOf: t,
    method,
    mark: null,
    pendingSettlement: false,
    expectedPayout: null,
    decisionMid: new Map(),
  });
  const { quantity, basis } = p.open;
  return {
    method,
    quantity,
    basis,
    averageCost: quantity > 0n ? quo(basis, quantity) : null,
    realized: p.realized.all.total,
    lastClose: p.realizedEvents.at(-1)?.kind ?? null,
    short: p.short,
  };
}
