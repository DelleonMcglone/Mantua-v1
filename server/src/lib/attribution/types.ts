/**
 * Task 025 — one trade as attribution sees it. A trade is one lot (the
 * buy that opened it) and the part of it one close event closed: a sale,
 * a settlement or a void. Its money comes from Task 023 (exact
 * micro-units, already split into trading result, fees and execution
 * cost); what was expected comes from the Task 020 call linked to the
 * buy; the Task 021 thesis, the closing price and the market move are
 * read beside it. Nothing here is recalculated: every number is an
 * earlier task's, and its source ids travel with it.
 */

import type { Micro } from "../pnl/dec.ts";
import type { Parts } from "../pnl/parts.ts";

/** What the Task 020 call recorded at the decision, per contract. */
export interface EntryCall {
  callId: number;
  call: string;
  /** A reassessment that followed a Wait carries the Wait's own call. */
  kind: string;
  asOf: number;
  netEvPerContract: number | null;
  netEvInterval: [number, number] | null;
  /** Average fill price, and with predicted fees and other costs (Task 016). */
  averagePrice: number | null;
  effectivePrice: number | null;
  /** The mid at the decision (Task 012), and Mantua's payout probability (Task 013). */
  mid: number | null;
  payoutProbability: number | null;
  recommendedContracts: number;
  bindingLimit: string;
  liquidity: string;
  robustness: string;
  signal: string;
  /** Task 024: whether the trade would have breached a limit. */
  breachedLimits: boolean;
}

export interface Trade {
  id: string;
  accountType: "paper" | "live";
  accountId: string;
  venue: string;
  currency: string;
  contractId: string;
  gameId: string;
  team: string;
  week: string;
  season: string;
  kind: "close" | "settlement" | "void";
  closedAt: number;
  openedAt: number;
  /** Task 023's figures for this lot's closed part. */
  quantity: Micro;
  proceeds: Micro;
  parts: Parts;
  /** The ledger events behind it. */
  eventIds: number[];
  /** The call linked to the opening buy, and the Wait it followed when it did; null when opened outside Mantua. */
  entry: EntryCall | null;
  wait: EntryCall | null;
  /** The Task 028 preview the opening order was confirmed from: its call and whether the trade went against it. */
  preview?: { id: string; call: string; againstCall: boolean } | null;
  /** The Task 021 thesis: its review label and whether it was invalidated before this close. */
  thesis: { id: number; reviewLabel: string | null; invalidatedBefore: boolean } | null;
  /** The last stored mid before kickoff on this contract, and the closing consensus (Task 001) as its payout probability (Task 013); null when none. */
  closingPrice: number | null;
  closingConsensus: number | null;
}
