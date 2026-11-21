/**
 * Task 014 — the cost hook. `evaluate(…, costs = null)` labels every output
 * "before fees and execution costs". The transaction-cost task supplies a
 * `CostModel`; given the fills, it returns the costs, and the same EV
 * output then carries net EV. Nothing here estimates a cost.
 */

import type { Fill } from "../venue-data/executable.ts";

export interface CostItem {
  name: string;
  usd: number;
}

export interface CostModel {
  /** An id recorded with every EV it was applied to. */
  id: string;
  /**
   * @param i the venue, contract, side and the per-level fills of the order
   * @returns total cost in USD with its items (fees, spread, slippage, …)
   */
  estimate(i: {
    venue: string;
    contractId: string;
    side: "buy";
    fills: readonly Fill[];
    asOf: number;
  }): { totalUsd: number; items: CostItem[] };
}

export const BEFORE_COSTS = "fees and execution costs (before fees and execution costs)";
