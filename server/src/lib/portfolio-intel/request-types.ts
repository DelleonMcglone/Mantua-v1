/**
 * PORT-03 — the engine's request: the portfolio, events and candidates of
 * one run, as read from stored data (`request.ts`) or made up by the test
 * kit. Types only.
 */

import type { CostResult } from "../costs/types.ts";
import type { SignalLoader } from "../ev/ev-inputs-read.ts";
import type { LiquidityLabel } from "../liquidity/label.ts";
import type { PayoutRule } from "../scenarios/position-payout.ts";
import type { Models } from "./dependency.ts";
import type { AccountType, IntelEvent, IntelPosition } from "./types.ts";

export type { SignalLoader };

/** A candidate as `portfolio-read.ts` reads it. It holds no expected return: only an approved signal gives one. */
export interface CandidateRequest {
  id: string;
  contractId: string;
  venue: string;
  eventId: string;
  outcome: string;
  side: "yes" | "no";
  teamKey: string | null;
  payoutBy?: Readonly<Record<string, number>>;
  /** The stored payout rule of the contract named; without one no signal can value it. */
  rule?: PayoutRule | null;
  /** The venue's smallest size, in contracts. */
  minContracts: number;
  /** The venue's largest single size and position limit (Task 013); null when it publishes none. */
  venueMaxContracts: number | null;
  venuePositionLimit: number | null;
  liquidityLabel: LiquidityLabel;
  /** Task 017's conservative capacity, contracts. */
  capacityContracts: number;
  /** When the contract settles and the stake is released; null when not known. */
  settlesAt: number | null;
  /** The costs module's estimate at a size (`costs/estimate.ts`): the only source of costs. */
  costs: (contracts: number) => CostResult;
}

/** What the engine is run on. `request.ts` builds it from stored data; no limits, settings, eligibility list or expected return. */
export interface AllocationRequest {
  asOf: number;
  accountType: AccountType;
  capitalUsd: number;
  availableUsd: number;
  existing: readonly IntelPosition[];
  /** Each with its kickoff: an event without one has no decision time and no signal. */
  events: readonly IntelEvent[];
  candidates: readonly CandidateRequest[];
  models?: Models;
  maxLockupDays?: number | null;
  /** The simulation seed: the only risk option a caller has. */
  seed?: number;
  /** Reads the approved signal's stored forecast; without it no candidate has a return. */
  loadSignal?: SignalLoader;
}
