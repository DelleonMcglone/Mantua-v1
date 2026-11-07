/**
 * Task 108 (D-144) — does the legacy model sit too close to 50%? Three
 * reads of the same question on the settled pregame views, pure:
 *
 *  1. Extremity: mean |p − 0.5| for the model and for the sportsbook
 *     reference on the same views; the paired difference with a bootstrap
 *     interval; the share of views where the model is the one nearer 50%.
 *  2. Market slope: OLS of logit(model) on logit(reference). Below 1 the
 *     model's log-odds are a compressed copy of the market's.
 *  3. Outcome slope: y ~ σ(a + b·logit p) for the model and the reference.
 *     b > 1 means outcomes were more extreme than the forecasts said —
 *     underconfidence; b < 1 overconfidence. Then the temperature grid asks
 *     whether one stretch τ would have helped, scored out of sample.
 *
 * Owner's post-mortem, 2026-11-07: the miss "is always in the same
 * direction"; this is the measurement that says whether one fix (a
 * temperature) replaces ten small ones.
 */

import { logit, clipProb } from "./calibration-blend.ts";
import {
  bootstrapSlope,
  fitLogistic,
  temperatureGrid,
  type FitPair,
  type LogisticFit,
  type TemperatureGrid,
} from "./confidence-fit.ts";
import { confidenceReading } from "./confidence-reading.ts";
import { isScoreable, referenceBpsOf, type ScoredRecord } from "./scoring.ts";
import { uniqueViews } from "./slices.ts";

export const CONFIDENCE_VERSION = "2026-11-07.1";

export interface ConfidenceReport {
  version: string;
  n: number;
  nWithReference: number;
  extremity: {
    modelMeanAbs: number | null;
    referenceMeanAbs: number | null;
    /** model − reference, probability points; negative = the model sits nearer 50%. */
    diff: number | null;
    diffCi95: [number, number] | null;
    shareModelNearer50: number | null;
  };
  marketSlope: { slope: number | null; intercept: number | null; n: number };
  outcomeSlope: {
    model: (LogisticFit & { ci95: [number, number] | null }) | null;
    reference: LogisticFit | null;
  };
  temperature: TemperatureGrid;
  reading: string;
}

const mean = (xs: readonly number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

function bootstrapMean(d: readonly number[], n = 2000): [number, number] | null {
  if (d.length < 2) return null;
  let seed = 20261107;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const means: number[] = [];
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < d.length; j += 1) s += d[Math.floor(rnd() * d.length)];
    means.push(s / d.length);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(0.025 * n)], means[Math.floor(0.975 * n)]];
}

function ols(
  xs: readonly number[],
  ys: readonly number[],
): { slope: number; intercept: number } | null {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

export function confidenceReport(records: readonly ScoredRecord[]): ConfidenceReport {
  const views = uniqueViews(records).filter(isScoreable);
  const withRef = views.filter((v) => referenceBpsOf(v) !== null);
  const pm = views.map((v) => v.agentBps / 10_000);
  const absModel = withRef.map((v) => Math.abs(v.agentBps / 10_000 - 0.5));
  const absRef = withRef.map((v) => Math.abs((referenceBpsOf(v) as number) / 10_000 - 0.5));
  const diffs = absModel.map((m, i) => m - absRef[i]);
  const market = ols(
    withRef.map((v) => logit(clipProb((referenceBpsOf(v) as number) / 10_000))),
    withRef.map((v) => logit(clipProb(v.agentBps / 10_000))),
  );
  const modelPairs: FitPair[] = views.map((v, i) => ({
    at: v.createdAt.getTime(),
    p: pm[i],
    y: v.outcome as 0 | 1,
  }));
  const refPairs: FitPair[] = withRef.map((v) => ({
    at: v.createdAt.getTime(),
    p: (referenceBpsOf(v) as number) / 10_000,
    y: v.outcome as 0 | 1,
  }));
  const modelFit = fitLogistic(modelPairs);
  const base: Omit<ConfidenceReport, "reading"> = {
    version: CONFIDENCE_VERSION,
    n: views.length,
    nWithReference: withRef.length,
    extremity: {
      modelMeanAbs: mean(absModel),
      referenceMeanAbs: mean(absRef),
      diff: mean(diffs),
      diffCi95: bootstrapMean(diffs),
      shareModelNearer50: diffs.length ? diffs.filter((d) => d < 0).length / diffs.length : null,
    },
    marketSlope: {
      slope: market?.slope ?? null,
      intercept: market?.intercept ?? null,
      n: withRef.length,
    },
    outcomeSlope: {
      model: modelFit ? { ...modelFit, ci95: bootstrapSlope(modelPairs) } : null,
      reference: fitLogistic(refPairs),
    },
    temperature: temperatureGrid(modelPairs),
  };
  return { ...base, reading: confidenceReading(base) };
}
