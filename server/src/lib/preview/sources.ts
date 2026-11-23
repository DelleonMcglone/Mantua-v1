/**
 * Task 028 — the source snapshot: what each module returned for one
 * proposed trade at the preview's moment, reshaped (fields picked and
 * renamed, never calculated) so every preview number is one field here.
 * Recorded with the preview, so each shown number can be traced to it.
 */

import type { AtSize } from "../sizing/at-size.ts";

export interface LimitRow {
  limit: string;
  scope: string;
  limitUsd: number | null;
  usedBefore: number;
  usedAfter: number;
  status: string;
}

export interface SourceSnapshot {
  asOf: number;
  ids: {
    bookSnapshotId: number | null;
    bookReceivedAt: number | null;
    specVersion: number | null;
    callRulesVersion: number | null;
    thesisId: number | null;
    feeScheduleVersion: number | null;
    riskPolicyVersion: number | null;
    correlationModel: number | string | null;
    previewSettingsVersion: number;
  };
  /** Tasks 012 and 013. */
  contract: {
    venue: string;
    title: string;
    outcomeLabel: string;
    kickoffMs: number | null;
    status: string | null;
    summary: string[];
    nonStandard: string[];
    specComplete: boolean;
    payoutPerContractUsd: number | null;
  };
  /** Task 020. */
  call: {
    call: string;
    reasons: string[];
    toCheck: string[];
    invalidatedIf: string[];
    wait: string | null;
    summary: string;
  };
  /** Task 021. */
  thesis: { id: number; state: string } | null;
  /** Task 012 at the chosen size, with Task 017's label. */
  executable: {
    averagePrice: number | null;
    worstPrice: number | null;
    mid: number | null;
    filledContracts: number | null;
    unfilledContracts: number | null;
    complete: boolean;
    stale: boolean;
    staleReasons: string[];
    liquidityLabel: string;
    liquidityReasons: string[];
  };
  /** Task 014's payout probability (the market consensus under D-163) and the venue mid. */
  consensus: { payoutProbability: number | null; marketMid: number | null };
  /** Tasks 017 and 018. */
  size: {
    chosen: number;
    recommended: number;
    recommendedReason: string | null;
    bindingLimit: string;
    conservativeCapacity: number | null;
    minOrder: number | null;
  };
  /** Task 018 at the chosen size (Tasks 014–016 inside). */
  atSize: AtSize | null;
  /** Task 016 at the chosen size. */
  costs: {
    available: boolean;
    reason: string | null;
    fees: number | null;
    spread: number | null;
    impact: number | null;
    delay: number | null;
    totalUsd: number | null;
    hurdlePerContract: number | null;
    includes: string[];
  };
  /** Tasks 015, 019 and 020. */
  risks: {
    robustness: string;
    why: string;
    flips: string[];
    pending: string[];
    waitNote: string | null;
  };
  /** Task 024's check_exposure at the chosen size. */
  exposure: {
    game: LimitRow | null;
    team: LimitRow | null;
    badWeekBefore: number;
    badWeekAfter: number;
    badWeekChange: number;
    concentrationBefore: number;
    concentrationAfter: number;
    availableBefore: number;
    availableAfter: number;
    breaches: string[];
    warnings: string[];
  } | null;
  /** Task 026. */
  riskStatus: {
    responses: string[];
    breaches: string[];
    warnings: string[];
    drawdownPct: number | null;
    factorSignalNote: string;
  } | null;
  /** Task 027's pre-trade checks for this order, without the preview requirement itself. */
  preTrade: { reasons: string[]; warnings: string[] };
  venues: { previewed: string; note: string };
}
