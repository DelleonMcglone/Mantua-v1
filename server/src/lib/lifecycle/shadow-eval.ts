/**
 * Task 010 — one candidate at one decision time: the criteria evidence
 * (docs/shadow-promotion-criteria.md), its Task 006 scorecard against the
 * decision-time market, the paired comparisons with production and the
 * market, closing line value, disagreement with production (how often
 * and how much, and the largest), and operational health. Every number
 * comes from the aligned rows and the run log. Pure and seeded.
 */

import { buildScorecard, type Scorecard } from "../calibration/scorecard.ts";
import { baseSegments } from "../calibration/segments.ts";
import { toLogit } from "../synthesis/terms.ts";
import type { AlignedRow } from "./aligned.ts";
import type { DecisionEvidence } from "./criteria.ts";
import { opsOf, type Ops, type RunLogRow } from "./shadow-ops.ts";
import {
  clv,
  coverage,
  favouriteBias,
  fullSeason,
  pairedLoss,
  recentCalibration,
  type Opts,
} from "./shadow-stats.ts";
import type { ModelRef } from "./types.ts";

export const MATERIAL_DISAGREEMENT = 0.2;

export interface DecisionInput {
  decision: string;
  candidate: ModelRef;
  production: ModelRef | null;
  rows: readonly AlignedRow[];
  log: readonly RunLogRow[];
  /** The run-log decision key ("report" / "inactives"). */
  runDecision: string;
  vault: DecisionEvidence["vault"];
  openCritical: number;
  nowMs: number;
  opts: Opts;
}

export interface DecisionReport {
  decision: string;
  candidate: ModelRef;
  evidence: DecisionEvidence;
  scorecard: Scorecard | null;
  clv: ReturnType<typeof clv>;
  bias: {
    candidate: ReturnType<typeof favouriteBias>;
    production: ReturnType<typeof favouriteBias>;
  };
  recent: ReturnType<typeof recentCalibration>;
  disagreement: {
    n: number;
    material: number;
    meanAbs: number | null;
    top: { gameId: string; cand: number; prod: number; diff: number }[];
  };
  ops: Ops;
}

function disagreement(rows: readonly AlignedRow[]): DecisionReport["disagreement"] {
  const d = rows.flatMap((r) =>
    r.cand === null || r.prod === null
      ? []
      : [{ gameId: r.gameId, cand: r.cand, prod: r.prod, diff: toLogit(r.cand) - toLogit(r.prod) }],
  );
  const top = [...d].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 5);
  return {
    n: d.length,
    material: d.filter((x) => Math.abs(x.diff) >= MATERIAL_DISAGREEMENT).length,
    meanAbs: d.length ? d.reduce((s, x) => s + Math.abs(x.diff), 0) / d.length : null,
    top,
  };
}

export function evaluateDecision(i: DecisionInput): DecisionReport {
  const scored = i.rows.filter((r) => r.y !== null && r.cand !== null);
  const forecasts = scored.map((r) => {
    const season =
      new Date(r.kickoffMs).getUTCMonth() >= 7
        ? new Date(r.kickoffMs).getUTCFullYear()
        : new Date(r.kickoffMs).getUTCFullYear() - 1;
    return {
      gameId: r.gameId,
      season,
      kickoffMs: r.kickoffMs,
      p: r.cand as number,
      y: r.y as 0 | 1,
      pMarket: r.market,
      pBase: null,
      segments: baseSegments(season, r.cand as number, r.market),
    };
  });
  const scorecard = forecasts.length
    ? buildScorecard(
        {
          forecaster: i.candidate.model,
          version: i.candidate.version,
          kind: "shadow",
          decision: i.decision,
          source: "live",
          seasons: [...new Set(forecasts.map((f) => f.season))],
          market: "decision-time consensus",
        },
        forecasts,
        i.opts,
      )
    : null;
  const ops = opsOf(i.log, i.candidate.model, i.runDecision, i.nowMs);
  const candBias = favouriteBias(i.rows, "cand", i.opts);
  const prodBias = favouriteBias(i.rows, "prod", i.opts);
  const evidence: DecisionEvidence = {
    decision: i.decision,
    n: scored.length,
    fullSeason: fullSeason(i.rows),
    coverage: coverage(i.rows) ?? 0,
    failureRate: ops.failureRate ?? 0,
    openCritical: i.openCritical,
    slopeCi: scorecard?.slope.ci ?? null,
    vsProduction: pairedLoss(i.rows, "cand", "prod", i.opts),
    biasFixed:
      prodBias !== null &&
      candBias !== null &&
      (prodBias.lo > 0 || prodBias.hi < 0) &&
      candBias.lo <= 0 &&
      candBias.hi >= 0,
    vsMarket: pairedLoss(i.rows, "cand", "market", i.opts),
    productionVsMarket: pairedLoss(i.rows, "prod", "market", i.opts),
    vault: i.vault,
  };
  return {
    decision: i.decision,
    candidate: i.candidate,
    evidence,
    scorecard,
    clv: clv(i.rows, i.opts),
    bias: { candidate: candBias, production: prodBias },
    recent: recentCalibration(i.rows, "cand", 100),
    disagreement: disagreement(i.rows),
    ops,
  };
}
