/**
 * Task 108 — the arithmetic behind the confidence measure: a two-parameter
 * logistic fit of outcomes on a forecast's log-odds (the slope says whether
 * the forecasts are too timid or too bold), and a temperature grid that
 * scores stretching the log-odds by τ on a chronological split. The fit,
 * bootstrap and Brier are the shared ones in lib/calibration (Task 006). Pure.
 */

import { bootstrapStatCi } from "../calibration/bootstrap.ts";
import { calibrationFit } from "../calibration/logistic.ts";
import { brier } from "../calibration/scores.ts";
import { clipProb, inverseLogit, logit, MIN_TEST_PAIRS } from "./calibration-blend.ts";

export interface FitPair {
  /** Sort key for the chronological split (unix ms). */
  at: number;
  p: number;
  y: 0 | 1;
}

export interface LogisticFit {
  intercept: number;
  /** 1 = calibrated; > 1 = outcomes more extreme than stated (underconfident); < 1 = overconfident. */
  slope: number;
}

/** y ~ σ(a + b·logit p) by the shared fit, shrunk toward (0, 1) by 1e-3; null below three games or one outcome. */
export function fitLogistic(pairs: readonly FitPair[]): LogisticFit | null {
  if (pairs.length < 3) return null;
  const fit = calibrationFit(
    pairs.map((q) => ({ p: clipProb(q.p), y: q.y })),
    { shrinkTowardOne: 1e-3 },
  );
  return fit ? { intercept: fit.intercept, slope: fit.slope } : null;
}

/** Seeded bootstrap 95% interval of the fitted slope. */
export function bootstrapSlope(
  pairs: readonly FitPair[],
  resamples = 400,
): [number, number] | null {
  if (pairs.length < 10) return null;
  const ci = bootstrapStatCi(
    pairs.length,
    (idx) => fitLogistic(idx.map((i) => pairs[i]))?.slope ?? null,
    { seed: 20261107, resamples },
  );
  return ci ? [ci.lo, ci.hi] : null;
}

export const TEMPERATURES = [0.75, 1, 1.25, 1.5, 2, 2.5, 3] as const;

/** p stretched (τ > 1) or squeezed (τ < 1) in log-odds. */
export const temper = (p: number, tau: number): number => inverseLogit(tau * logit(clipProb(p)));

export interface TemperatureRow {
  tau: number;
  train: number | null;
  test: number | null;
  all: number | null;
}

export interface TemperatureGrid {
  rows: TemperatureRow[];
  nTrain: number;
  nTest: number;
  splitAt: number | null;
  /** The τ with the best held-out Brier when the test half is large enough and it beats τ = 1; else 1. */
  recommendedTau: number;
  note: string;
}

const brierOf = (pairs: readonly FitPair[], tau: number): number | null =>
  brier(pairs.map((q) => ({ p: temper(q.p, tau), y: q.y })));

/** Same split rule as the shrinkage grid (Task 082): half chronological, MIN_TEST_PAIRS on the held-out half. */
export function temperatureGrid(input: readonly FitPair[], trainShare = 0.5): TemperatureGrid {
  const pairs = [...input].sort((p, q) => p.at - q.at);
  const cut = Math.floor(pairs.length * trainShare);
  const train = pairs.slice(0, cut);
  const test = pairs.slice(cut);
  const rows = TEMPERATURES.map((tau) => ({
    tau,
    train: brierOf(train, tau),
    test: brierOf(test, tau),
    all: brierOf(pairs, tau),
  }));
  const asIs = rows.find((r) => r.tau === 1)?.test ?? null;
  let recommendedTau = 1;
  let note = "τ = 1 (as is): ";
  if (test.length < MIN_TEST_PAIRS) {
    note += `test set has ${String(test.length)} views, fewer than ${String(MIN_TEST_PAIRS)} — no temperature can be justified yet`;
  } else {
    const best = rows
      .filter((r) => r.test !== null)
      .reduce((p, r) => ((r.test as number) < (p.test as number) ? r : p));
    if (asIs !== null && best.tau !== 1 && (best.test as number) < asIs) {
      recommendedTau = best.tau;
      note = `τ = ${String(best.tau)}: held-out Brier ${(best.test as number).toFixed(4)} vs ${asIs.toFixed(4)} as is, on ${String(test.length)} views`;
    } else {
      note += `no temperature beat the as-is held-out Brier${asIs === null ? "" : ` (${asIs.toFixed(4)})`} on ${String(test.length)} views`;
    }
  }
  return {
    rows,
    nTrain: train.length,
    nTest: test.length,
    splitAt: test[0]?.at ?? null,
    recommendedTau,
    note,
  };
}
