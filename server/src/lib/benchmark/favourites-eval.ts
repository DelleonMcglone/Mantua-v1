/**
 * Task 003 (D-155) — every registry version against the market on the
 * same held-out games, with the brief's numbers: the harness evaluation,
 * the favourite-band bias with intervals, the slope interval, the paired
 * loss differences against `v_current` with intervals, the disagreement
 * summary, and the mechanical promotion verdict. Pure apart from the
 * forecasters' calls.
 */

import { bucketBias, promotionVerdict, slopeCi, type BandBias } from "./bias.ts";
import type { BenchGame, Forecaster } from "./forecaster.ts";
import type { Decision, ScoredGame } from "./harness.ts";
import type { ThreeWaySplit } from "./oos.ts";
import { evaluateModel, type ModelEvaluation } from "./run.ts";
import { bootstrapMeanCi, type MeanCi } from "./significance.ts";
import {
  disagreementSummary,
  forecasterForVersion,
  type DisagreementSummary,
} from "./version-forecaster.ts";
import { type ModelVersion, V_CURRENT } from "./versions.ts";

export interface VersionResult {
  version: ModelVersion;
  forecasterVersion: string;
  evaluation: ModelEvaluation;
  bias: BandBias[];
  slopeCi95: MeanCi | null;
  /** Candidate − v_current per game, on the games both scored. */
  vsCurrent: { n: number; brier: MeanCi | null; logLoss: MeanCi | null } | null;
  disagreement: DisagreementSummary;
  promotion: { ready: boolean; failed: string[] };
}

const pairLosses = (a: readonly ScoredGame[], b: readonly ScoredGame[]) => {
  const byId = new Map(b.map((g) => [g.gameId, g]));
  const brier: number[] = [];
  const logLoss: number[] = [];
  const ll = (p: number, y: 0 | 1) =>
    -Math.log(Math.min(1 - 1e-6, Math.max(1e-6, y === 1 ? p : 1 - p)));
  for (const g of a) {
    const c = byId.get(g.gameId);
    if (!c) continue;
    brier.push((g.pModel - g.y) ** 2 - (c.pModel - c.y) ** 2);
    logLoss.push(ll(g.pModel, g.y) - ll(c.pModel, c.y));
  }
  return { brier, logLoss };
};

/**
 * Evaluate the versions, `v_current` first (it is the paired reference).
 * @param seed bootstrap seed, recorded on the run
 */
export async function evaluateVersions(
  versions: readonly ModelVersion[],
  games: readonly BenchGame[],
  market: Forecaster,
  split: ThreeWaySplit,
  decision: Decision,
  seed: number,
): Promise<VersionResult[]> {
  const ordered = [V_CURRENT, ...versions.filter((v) => v.name !== V_CURRENT.name)];
  const results: VersionResult[] = [];
  let current: VersionResult | null = null;
  for (const version of ordered) {
    const forecaster = await forecasterForVersion(version, games, split, decision);
    const evaluation = await evaluateModel(games, forecaster, market, { decision, split }, seed);
    const scored = evaluation.games;
    const bias = bucketBias(scored, seed);
    const slope = slopeCi(
      scored.map((g) => ({ p: g.pModel, y: g.y })),
      seed,
    );
    let vsCurrent: VersionResult["vsCurrent"] = null;
    if (current) {
      const d = pairLosses(scored, current.evaluation.games);
      vsCurrent = {
        n: d.brier.length,
        brier: bootstrapMeanCi(d.brier, { seed }),
        logLoss: bootstrapMeanCi(d.logLoss, { seed }),
      };
    }
    const promotion = promotionVerdict({
      slopeCi: slope,
      bucketGapCis: bias.map((b) => b.modelMinusActual.ci95),
      brierDiffCi: vsCurrent ? vsCurrent.brier : { lo: 0, hi: 0 },
      logLossDiffCi: vsCurrent ? vsCurrent.logLoss : { lo: 0, hi: 0 },
    });
    const r: VersionResult = {
      version,
      forecasterVersion: forecaster.version,
      evaluation,
      bias,
      slopeCi95: slope,
      vsCurrent,
      disagreement: disagreementSummary(scored),
      promotion,
    };
    results.push(r);
    current ??= r;
  }
  return results;
}

/** Overcorrection check: a favourite band whose model − actual interval sits above zero. */
export function overcorrectedBands(bias: readonly BandBias[]): string[] {
  return bias
    .filter((b) => b.modelMinusActual.ci95 !== null && b.modelMinusActual.ci95.lo > 0)
    .map((b) => b.band);
}
