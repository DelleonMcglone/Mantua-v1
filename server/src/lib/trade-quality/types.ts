/**
 * Task 020 — what the trade quality call reads and returns. `Facts` is
 * everything Tasks 008–019 say about one opportunity at as_of, already
 * computed by those modules: this task computes no probability, EV, cost,
 * size or scenario of its own. The assessment is the checklist, the call
 * and its reasons, each traced to a source.
 */

import type { EvLabel } from "../ev/label.ts";
import type { Category } from "../explain/classify.ts";
import type { LiquidityLabel } from "../liquidity/label.ts";

export interface Facts {
  contractId: string;
  side: "yes" | "no";
  gameId: string;
  venue: string;
  asOf: number;
  kickoffMs: number;
  /** Tasks 011 and 008: an approved signal is in use, and its evidence flag. */
  signal: { approved: boolean; source: string; evidence: boolean };
  /** Task 013. */
  spec: {
    present: boolean;
    complete: boolean;
    missing: string[];
    unreviewedChange: boolean;
    version: number | null;
  };
  /** Task 012: staleness and data-quality flags. */
  data: { stale: boolean; staleReasons: string[]; qualityFlags: string[] };
  /** Task 017, and whether the quote fills completely at the proposed size. */
  liquidity: {
    label: LiquidityLabel;
    reasons: string[];
    executableAtSize: boolean;
    depthNow: number | null;
    depthUsuallyLater: number | null;
    bestWindow: string | null;
  };
  /** Tasks 014–016: net EV after costs at the proposed size. */
  ev: {
    label: EvLabel;
    netEvPerContract: number | null;
    interval: [number, number] | null;
    perDollar: number | null;
    minPerDollar: number;
    notEvaluable: string | null;
    afterCosts: boolean;
  };
  /** Task 018. */
  size: {
    contracts: number;
    dollars: number;
    reason: string | null;
    bindingLimit: string;
    minOrder: number;
  };
  /** Task 019. */
  robustness: {
    label: "robust" | "mixed" | "fragile" | "not applicable";
    why: string;
    flips: { scenario: string; kind: string }[];
    waitNote: string | null;
    breakEvenPriceMoveCents: number | null;
  };
  /** Task 009; null when there is no model disagreement to classify. */
  disagreement: { category: Category; note: string } | null;
  /** Tasks 015 and 019: information due before kickoff that would narrow the interval or flip the decision. */
  pending: { what: string; at: number; wouldFlip: boolean }[];
  /** Mantua's payout probability and the venue's mid, for the gap check. */
  gap: { payoutProbability: number | null; marketMid: number | null };
  research?: { unreflected: { key: string; claim: string }[] }; // Task 030 rule R-2
  /** The fill price the size was evaluated at: for the invalidation condition and the track record. */
  price: {
    average: number | null;
    /** Average fill plus fees and other costs (Task 016). */ effective: number | null;
  };
  /** Task 024's pre-trade exposure check at the proposed size, when one was run. */
  exposure?: {
    breaches: string[];
    warnings: string[];
    overBudget: boolean;
    correlationModel: number | string;
  };
  sources: Record<string, string | number | null>;
}

export type ItemResult = "pass" | "fail" | "warning";
export const ITEM_IDS = [
  "reliability",
  "contract",
  "data",
  "executable_price",
  "net_ev",
  "size",
  "robustness",
  "disagreement",
  "pending_information",
  "portfolio_fit",
] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export interface ChecklistItem {
  n: number;
  id: ItemId;
  result: ItemResult;
  /** What was found, in plain terms. */
  value: string;
  /** Which task's output this is. */
  source: string;
}

export type Call = "Actionable" | "Investigate" | "Wait" | "Pass";
export interface Assessment {
  contractId: string;
  side: "yes" | "no";
  gameId: string;
  venue: string;
  asOf: number;
  kickoffMs: number;
  call: Call;
  rulesVersion: number;
  checklist: ChecklistItem[];
  /** Pass: every reason. */
  reasons: string[];
  /** Investigate: exactly what to check. */
  toCheck: string[];
  /** Wait: the trigger and what would follow. */
  wait: { trigger: string; at: number; actionableIf: string; passIf: string } | null;
  /** Actionable: the size, its net EV, the robustness and when it stops being actionable. */
  actionable: {
    contracts: number;
    dollars: number;
    netEvPerContract: number;
    netEvInterval: [number, number];
    robustness: string;
    invalidatedIf: string[];
  } | null;
  /** The key the slate ranks by: conservative net EV per dollar. */
  rankKey: number | null;
  summary: string;
  sources: Record<string, string | number | null>;
  note: string;
  /** Task 026: when the risk policy changed the call, the call the rules made and why it changed. */
  policy?: { originalCall: Call; responses: string[] };
}

export const NOTE =
  "An assessment, not an instruction: you decide. No order is placed or prepared.";
