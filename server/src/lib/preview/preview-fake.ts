/**
 * Task 028 — test helpers: a complete source snapshot for one trade, as
 * the source modules would return it, and a frame. Never imported by
 * production code.
 */

import type { Frame } from "./assemble.ts";
import type { SourceSnapshot } from "./sources.ts";

export const T0 = Date.parse("2026-11-29T17:00:00Z");

/** @param over fields to replace, section by section */
export function snapshot(over: Partial<SourceSnapshot> = {}): SourceSnapshot {
  return {
    asOf: T0,
    ids: {
      bookSnapshotId: 41,
      bookReceivedAt: T0 - 500,
      specVersion: 3,
      callRulesVersion: 1,
      thesisId: 7,
      feeScheduleVersion: 3,
      riskPolicyVersion: 2,
      correlationModel: 1,
      previewSettingsVersion: 1,
    },
    contract: {
      venue: "polymarket",
      title: "Dolphins vs. Bills",
      outcomeLabel: "Dolphins",
      kickoffMs: T0 + 3_600_000,
      status: "open",
      summary: ["Pays $1 if the Dolphins win, overtime included."],
      nonStandard: ["A tie pays 50¢ per contract."],
      specComplete: true,
      payoutPerContractUsd: 1,
    },
    call: {
      call: "Actionable",
      reasons: [],
      toCheck: [],
      invalidatedIf: ["the ask rises above 0.47"],
      wait: null,
      summary: "Actionable at 100 contracts.",
    },
    thesis: { id: 7, state: "active" },
    executable: {
      averagePrice: 0.452,
      worstPrice: 0.46,
      mid: 0.445,
      filledContracts: 100,
      unfilledContracts: 0,
      complete: true,
      stale: false,
      staleReasons: [],
      liquidityLabel: "adequate",
      liquidityReasons: ["spread 1¢"],
    },
    consensus: { payoutProbability: 0.5, marketMid: 0.445 },
    size: {
      chosen: 100,
      recommended: 80,
      recommendedReason: null,
      bindingLimit: "maxPctPerGame",
      conservativeCapacity: 300,
      minOrder: 5,
    },
    atSize: {
      contracts: 100,
      quote: {
        label: "positive",
        netEv: 0.035,
        low: 0.004,
        high: 0.066,
        price: 0.465,
        notRefunded: 0.013,
        pCentral: 0.5,
        p25: 0.48,
        p10: 0.47,
        pVoid: 0.003,
      },
      totalCostUsd: 46.5,
      maxLossUsd: 46.5,
      maxPayoutUsd: 100,
      netEvUsd: 3.5,
      netEvIntervalUsd: [0.4, 6.6],
      breakEvenProbability: 0.465,
      marginOverBreakEven: 0.035,
      overRecommendation: 20,
    },
    costs: {
      available: true,
      reason: null,
      fees: 1.24,
      spread: 0.7,
      impact: 0.2,
      delay: 0.05,
      totalUsd: 2.19,
      hurdlePerContract: 0.013,
      includes: ["spread", "impact", "fees", "delay"],
    },
    risks: {
      robustness: "mixed",
      why: "Holds in 5 of 7 scenarios.",
      flips: ["consensus moves 3 points"],
      pending: ["injury report at 16:30"],
      waitNote: null,
    },
    exposure: {
      game: {
        limit: "maxPctPerGame",
        scope: "g1",
        limitUsd: 300,
        usedBefore: 0,
        usedAfter: 46.5,
        status: "ok",
      },
      team: {
        limit: "maxPctPerTeam",
        scope: "MIA",
        limitUsd: 500,
        usedBefore: 0,
        usedAfter: 46.5,
        status: "ok",
      },
      badWeekBefore: 0,
      badWeekAfter: 46.5,
      badWeekChange: 46.5,
      concentrationBefore: 0,
      concentrationAfter: 1,
      availableBefore: 10_000,
      availableAfter: 9953.5,
      breaches: [],
      warnings: [],
    },
    riskStatus: {
      responses: [],
      breaches: [],
      warnings: [],
      drawdownPct: 0,
      factorSignalNote: "No approved signal (D-163): the trade adds no factor or signal exposure.",
    },
    preTrade: { reasons: [], warnings: [] },
    venues: { previewed: "polymarket", note: "Polymarket is the only approved venue (D-164)." },
    ...over,
  };
}

/** @param over frame fields to replace */
export const frame = (over: Partial<Frame> = {}): Frame => ({
  id: "pv-1",
  createdAt: T0,
  expiresAt: T0 + 60_000,
  settingsVersion: 1,
  input: {
    contractId: "tok",
    side: "yes",
    accountId: "paper-a",
    kind: "limit",
    limitPrice: 0.46,
    size: 100,
  },
  refreshedFrom: null,
  ...over,
});
