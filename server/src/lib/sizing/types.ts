/**
 * Task 018 — what sizing reads and returns. An `Opportunity` is one
 * contract and side at as_of, with a function giving Tasks 014–017's
 * result at any size reduced to what sizing needs (`Quote`). Sizing never
 * prices anything itself.
 */

import type { EvLabel } from "../ev/label.ts";
import type { LiquidityLabel } from "../liquidity/label.ts";

export interface Quote {
  /** Task 014's label, on net EV. */
  label: EvLabel;
  /** Net EV per contract with its 95% interval (Tasks 014–016). */
  netEv: number;
  low: number;
  high: number;
  /** Net effective price per contract: average fill + fees + other costs (Task 016). */
  price: number;
  /** The part of the price a void does not refund (fees and other costs). */
  notRefunded: number;
  /** Payout probability (Task 013): central, 25th and 10th percentile (Task 015), and the void probability. */
  pCentral: number;
  p25: number;
  p10: number;
  pVoid: number;
}

export interface Opportunity {
  contractId: string;
  side: "yes" | "no";
  venue: string;
  gameId: string;
  /** The team the position pays on. */
  teamKey: string;
  asOf: number;
  minOrder: number;
  /** Venue limits (Task 013); null when the venue publishes none. */
  maxOrder: number | null;
  positionLimit: number | null;
  liquidityLabel: LiquidityLabel;
  /** Task 017's conservative capacity, contracts. */
  conservativeCapacity: number;
  /** Tasks 014–017 at a size; null when that size cannot be evaluated or does not fill. */
  at: (size: number) => Quote | null;
  sources: Record<string, string | number | null>;
}

export interface CapValue {
  name: string;
  /** Contracts allowed by this cap; null when it does not apply (e.g. the venue publishes no limit). */
  contracts: number | null;
  note: string;
}

export interface SizeResult {
  contractId: string;
  side: "yes" | "no";
  gameId: string;
  /** Recommended size. Zero comes with `reason`. */
  contracts: number;
  dollars: number;
  pctOfCapital: number;
  reason: string | null;
  /** The limit that decided the size, in plain terms. */
  bindingLimit: string;
  chain: {
    conservativeProbability: number;
    centralProbability: number;
    price: number;
    fullKelly: number;
    fractionalKelly: number;
    kellyContracts: number;
    caps: CapValue[];
  } | null;
  risk: {
    netEvPerContract: number;
    netEvInterval: [number, number];
    netEvUsd: number;
    maxLossUsd: number;
    probabilityOfLoss: number;
  } | null;
  sensitivity: { atCentralProbability: number; atTenthPercentile: number } | null;
  /** Conservative net EV per dollar staked: the slate's ranking key. */
  rankKey: number;
  sources: Record<string, string | number | null>;
  note: string;
}

export const NOTE = "A recommendation only: you decide. No order is placed or prepared.";
