/**
 * Task 108 — the arithmetic behind the confidence measure: a two-parameter
 * logistic fit of outcomes on a forecast's log-odds (the slope says whether
 * the forecasts are too timid or too bold), and a temperature grid that
 * scores stretching the log-odds by τ on a chronological split. Pure.
 */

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

/** Newton–Raphson on y ~ σ(a + b·logit p), ridge-stabilised; null below two distinct outcomes. */
export function fitLogistic(pairs: readonly FitPair[]): LogisticFit | null {
  if (pairs.length < 3 || !pairs.some((q) => q.y === 1) || !pairs.some((q) => q.y === 0))
    return null;
  const x = pairs.map((q) => logit(clipProb(q.p)));
  let a = 0;
  let b = 1;
  const ridge = 1e-3;
  for (let it = 0; it < 50; it += 1) {
    let g0 = 0;
    let g1 = 0;
    let h00 = ridge;
    let h01 = 0;
    let h11 = ridge;
    for (let i = 0; i < pairs.length; i += 1) {
      const mu = inverseLogit(a + b * x[i]);
      const r = pairs[i].y - mu;
      const w = mu * (1 - mu);
      g0 += r;
      g1 += r * x[i];
      h00 += w;
      h01 += w * x[i];
      h11 += w * x[i] * x[i];
    }
    g0 -= ridge * a;
    g1 -= ridge * (b - 1);
    const det = h00 * h11 - h01 * h01;
    if (det <= 0) break;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return Number.isFinite(a) && Number.isFinite(b) ? { intercept: a, slope: b } : null;
}

/** Seeded bootstrap 95% interval of the fitted slope. */
export function bootstrapSlope(
  pairs: readonly FitPair[],
  resamples = 400,
): [number, number] | null {
  if (pairs.length < 10) return null;
  let seed = 20261107;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const slopes: number[] = [];
  for (let i = 0; i < resamples; i += 1) {
    const sample = pairs.map(() => pairs[Math.floor(rnd() * pairs.length)]);
    const fit = fitLogistic(sample);
    if (fit) slopes.push(fit.slope);
  }
  if (slopes.length < resamples / 2) return null;
  slopes.sort((p, q) => p - q);
  return [slopes[Math.floor(0.025 * slopes.length)], slopes[Math.floor(0.975 * slopes.length)]];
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
  pairs.length === 0
    ? null
    : pairs.reduce((s, q) => s + (temper(q.p, tau) - q.y) ** 2, 0) / pairs.length;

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
