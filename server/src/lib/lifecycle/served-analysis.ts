/**
 * Task 010 — the analysis the user sees when the NFL win-probability slot
 * serves the market consensus (kill switch, demotion, or no approved
 * production model). The estimator ran, but none of its output may be
 * shown or used: the probability is the market's, the estimator's
 * evidence, attribution and injury costs are dropped, the suggestion is
 * "hold" (the market cannot disagree with itself) and the statement says
 * what is shown. While the estimator is production, the analysis is
 * unchanged. Pure.
 */

import type { SportsAnalysis } from "../agent/sports-intelligence.ts";
import type { EdgeQualification } from "../sports/edge-qualification.ts";
import type { Served } from "./serving.ts";

export function servedAnalysis(a: SportsAnalysis, s: Served): SportsAnalysis {
  if (s.source === "model" || s.bps === null) return a;
  return {
    ...a,
    probabilityBps: s.bps,
    method: "market consensus (no approved production model)",
    evidence: [],
    discrepancyBps: null,
    confidence: "low",
    suggestedAction: { kind: "hold", rationale: s.statement },
    attribution: {
      units: "bps",
      baselineBps: s.bps,
      terms: [],
      sumBps: s.bps,
      clampedTo: null,
      finalBps: s.bps,
    },
    injuryContributions: { team: [], opponent: [] },
    disclaimers: [...a.disclaimers, s.statement],
  };
}

/**
 * The edge result when the market consensus is served: there is no Mantua
 * estimate, so nothing can qualify as an edge (a gap between the sportsbook
 * line and the pool is not Mantua's view).
 */
export const NO_ESTIMATE_EDGE = (s: Served): EdgeQualification => ({
  status: "none",
  gapVsPoolBps: null,
  gapVsBookBps: null,
  blockers: [s.statement],
  summary:
    "No production model is active, so there is no Mantua estimate to compare with the pool: nothing to act on.",
});
