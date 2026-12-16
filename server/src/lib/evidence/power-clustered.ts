/**
 * Track B4 follow-up — the Task 007 power study again, with games grouped
 * by NFL week. Same development data (walk-forward 2021–2025 against the
 * closing line), same statistics, same improvements δ, same α as the
 * targets in docs/evaluation-plan-007.md §8. What changes: the variance of
 * each test statistic is the cluster-robust one, with the season-week as
 * the cluster, and each target is grown by the measured design effect.
 *
 * This only computes. The registered targets (D-163 C-4) are the owner's;
 * whether they change is the owner's decision. Pure.
 */
import { lossLog } from "../calibration/scores.ts";
import { bootstrapStatCi } from "../calibration/bootstrap.ts";
import {
  clusterBootstrapStatsCi,
  clusteredDesignEffect,
  type DesignEffect,
} from "../calibration/cluster-bootstrap.ts";
import type { ClvRow } from "./clv.ts";
import { combinationGain, fitCombination } from "./combination.ts";
import type { MarketRow } from "./encompassing.ts";
import { requiredNClustered, type ClusteredTarget } from "./power-cluster.ts";

export interface ClusteredSigma {
  model: string;
  mode: string;
  paired: DesignEffect | null;
  gain: DesignEffect | null;
}

/** Week cluster key of a game, e.g. "2023-W07". */
export type WeekOf = (gameId: string) => string;

/** Same statistics as `power-study.ts` `sigmaLine`, with their design effects by week. */
export function clusteredSigma(
  model: string,
  mode: string,
  rows: readonly MarketRow[],
  weekOf: WeekOf,
): ClusteredSigma {
  const paired = rows.map((r) => lossLog(r.model, r.y) - lossLog(r.market, r.y));
  const fit = fitCombination(rows.filter((r) => r.season <= 2023));
  const later = rows.filter((r) => r.season >= 2024);
  const gains = fit
    ? later.map((r) => combinationGain([r], fit, { seed: 1, resamples: 1 }).logLoss.mean)
    : [];
  return {
    model,
    mode,
    paired: clusteredDesignEffect(
      paired,
      rows.map((r) => weekOf(r.gameId)),
    ),
    gain: gains.length
      ? clusteredDesignEffect(
          gains,
          later.map((r) => weekOf(r.gameId)),
        )
      : null,
  };
}

/** OLS slope of the line's move on the model's disagreement (as clv.ts). */
function slope(rows: readonly ClvRow[], idx: readonly number[]): number | null {
  const d = idx.map((i) => rows[i].pModel - rows[i].pDecision);
  const m = idx.map((i) => rows[i].pClose - rows[i].pDecision);
  const md = d.reduce((s, x) => s + x, 0) / d.length;
  const mm = m.reduce((s, x) => s + x, 0) / m.length;
  const sxx = d.reduce((s, x) => s + (x - md) ** 2, 0);
  if (sxx === 0) return null;
  return d.reduce((s, x, i) => s + (x - md) * (m[i] - mm), 0) / sxx;
}

/**
 * Design effect of week clustering on the closing-line-value slope: the
 * squared ratio of the week-resampled interval's width to the
 * game-resampled one (same seed, same resamples).
 */
export function clvDesignEffect(
  rows: readonly ClvRow[],
  weeks: readonly string[],
): { n: number; clusters: number; deff: number } | null {
  if (rows.length < 20) return null;
  const iid = bootstrapStatCi(rows.length, (idx) => slope(rows, idx));
  const clus = clusterBootstrapStatsCi(weeks, (idx) => [slope(rows, idx)])[0];
  if (!iid || !clus || iid.hi === iid.lo) return null;
  return {
    n: rows.length,
    clusters: new Set(weeks).size,
    deff: ((clus.hi - clus.lo) / (iid.hi - iid.lo)) ** 2,
  };
}

export const medianOf = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface TargetRow {
  test: string;
  registered: number;
  sigma: number | null;
  delta: number | null;
  medianDeff: number;
  maxDeff: number;
  clustered: ClusteredTarget | null;
  /** registered × median deff, for tests whose target is not a closed form here. */
  scaled: number;
}

/** The three C-4 targets, recomputed with the median design effect. */
export function clusteredTargets(input: {
  sigmaGain: number;
  sigmaPaired: number;
  deffGain: readonly number[];
  deffPaired: readonly number[];
  deffClv: readonly number[];
  meanWeekSize: number;
}): TargetRow[] {
  const row = (
    test: string,
    registered: number,
    deffs: readonly number[],
    spec: { sigma: number; delta: number; sides: 1 | 2 } | null,
  ): TargetRow => {
    const medianDeff = medianOf(deffs) ?? 1;
    const maxDeff = deffs.length ? Math.max(...deffs) : 1;
    return {
      test,
      registered,
      sigma: spec?.sigma ?? null,
      delta: spec?.delta ?? null,
      medianDeff,
      maxDeff,
      clustered: spec
        ? requiredNClustered({
            ...spec,
            alpha: 0.05,
            power: 0.8,
            deff: medianDeff,
            meanClusterSize: input.meanWeekSize,
          })
        : null,
      scaled: Math.ceil(registered * Math.max(1, medianDeff) - 1e-9),
    };
  };
  return [
    row("Outcome tests (combination gain 0.005)", 1385, input.deffGain, {
      sigma: input.sigmaGain,
      delta: 0.005,
      sides: 1,
    }),
    row("Market more reliable (log-loss gap 0.02)", 849, input.deffPaired, {
      sigma: input.sigmaPaired,
      delta: 0.02,
      sides: 2,
    }),
    row("Closing line value (slope 0.03)", 300, input.deffClv, null),
  ];
}
