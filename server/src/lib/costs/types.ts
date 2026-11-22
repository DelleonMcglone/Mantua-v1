/**
 * Task 016 — the costs object. One decomposition, used everywhere:
 *
 *   total execution cost = (average fill − mid) + fees + delay + other
 *                        =  spread + impact      + fees + delay + other
 *
 * Spread and impact are already inside the average fill price that Task
 * 014's EV pays, so each component says whether it is `inFillPrice`. Net
 * EV subtracts only the components that are not (`subtractUsd`): fees,
 * delay and other. Spread and impact are shown for information and are
 * never subtracted again.
 */

import type { Bucket } from "../uncertainty/price.ts";
import type { OrderBook } from "../venue-data/model.ts";
import type { OrderType } from "./fees.ts";
import type { FeeVersion } from "./schedule.ts";

export type CostPath = "hold_to_settlement" | "close_before_settlement";
export type ComponentName = "spread" | "impact" | "fees" | "delay" | "other";

export interface CostComponent {
  name: ComponentName;
  usd: number;
  perContract: number;
  /** True: already inside the average fill price; never subtracted from EV again. */
  inFillPrice: boolean;
  /** For delay: the 80% range in USD. */
  rangeUsd?: [number, number];
  note: string;
}

export interface CostInput {
  venue: string;
  contractId: string;
  side: "buy";
  orderType: OrderType;
  path: CostPath;
  size: number;
  asOf: number;
  /** The book at as_of (Task 012). */
  book: OrderBook;
  /** Every known fee schedule version of the venue. */
  versions: readonly FeeVersion[];
  /** The contract's fee schedule reference (Task 013). */
  feeType: string | null;
  /** Task 015's measured price movement for the book's liquidity bucket, or null. */
  priceRisk: { sd: number; pairs: number; mean: number; bucket: Bucket } | null;
  /** A resting order's measured fill probability (maker path), or null. */
  makerFill?: { probability: number; pairs: number } | null;
}

export interface Costs {
  available: true;
  venue: string;
  contractId: string;
  side: "buy";
  orderType: OrderType;
  path: CostPath;
  sizeContracts: number;
  filledContracts: number;
  unfilledContracts: number;
  mid: number | null;
  bestPrice: number;
  averagePrice: number;
  components: CostComponent[];
  /** Spread + impact + fees + delay + other. */
  totalUsd: number;
  totalPerContract: number;
  /** Fees + delay + other: what net EV subtracts on top of the fill price. */
  subtractUsd: number;
  subtractPerContract: number;
  /** Per-account costs: shown, never spread over trades. */
  perAccount: { name: string; usd: number | null; note: string; source: string }[];
  schedule: { venue: string; version: number; validFrom: number; feeType: string; review: string };
  maker: {
    restingPrice: number;
    fillProbability: number | null;
    costIfNotFilledPerContract: number;
    expectedNotFilledCostPerContract: number | null;
    note: string;
  } | null;
  exit: { components: CostComponent[]; totalUsd: number; note: string } | null;
  includes: string[];
  excludes: string[];
  assumptions: string[];
  sources: string[];
}

export type CostResult = Costs | { available: false; reason: string };
