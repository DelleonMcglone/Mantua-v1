/**
 * Task 014 — the cost hook. Without a cost model, `evaluate` labels every
 * output "before fees and execution costs". Task 016 supplies the model:
 * given the order and the book at as_of it returns the costs object
 * (`lib/costs`), and the same EV output then carries net EV, its interval
 * and the label on net EV. Nothing here estimates a cost.
 */

import type { CostResult } from "../costs/types.ts";
import type { Bucket } from "../uncertainty/price.ts";
import type { OrderBook } from "../venue-data/model.ts";

export interface CostRequest {
  venue: string;
  contractId: string;
  side: "buy";
  size: number;
  asOf: number;
  /** The book of the contract bought, at as_of. */
  book: OrderBook;
  /** The contract's fee schedule reference (Task 013), or null when not published. */
  feeType: string | null;
  /** Task 015's measured price movement for the book's liquidity bucket. */
  priceRisk: { sd: number; pairs: number; mean: number; bucket: Bucket } | null;
}

export interface CostModel {
  /** An id recorded with every EV it was applied to. */
  id: string;
  /** @returns the costs object, or why costs cannot be estimated (the EV is then not evaluable) */
  estimate(i: CostRequest): CostResult;
}

export const BEFORE_COSTS = "fees and execution costs (before fees and execution costs)";
export const AFTER_COSTS = "after fees and execution costs";
