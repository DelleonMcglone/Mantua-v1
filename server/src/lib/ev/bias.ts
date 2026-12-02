/**
 * Task 014 — are EV estimates unbiased? For flat-size entries taken at the
 * decision times, compare predicted EV per contract with the realized EV
 * (payout received − price paid): realized ÷ predicted as a ratio of sums,
 * and the mean of realized − predicted, each with a seeded bootstrap CI
 * (Task 006's Mulberry32), overall, by EV bucket and by label. Results are
 * before fees and execution costs. Pure.
 */

import { seededRandom } from "../calibration/random.ts";

export interface BacktestEntry {
  contractId: string;
  gameId: string;
  decision: string;
  predicted: number;
  realized: number;
  label: string;
  /** Task 015: the payout probability and the EV's 95% interval, for EV coverage. */
  payout?: number;
  low?: number;
  high?: number;
}

/** The saved backtest configuration: seed, resamples, size, decision times. */
export const BACKTEST_CONFIG = {
  seed: 20261121,
  resamples: 2000,
  sizeContracts: 10,
  decisions: ["kickoff − 24 h", "kickoff − 1 h"],
} as const;
export type BacktestConfig = typeof BACKTEST_CONFIG;

/** Rounded to four decimals; −0 is reported as 0. */
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const BUCKETS = ["< −0.05", "−0.05 to 0", "0 to 0.05", "≥ 0.05"] as const;

/** @param predicted EV per contract */
export function bucketOf(predicted: number): (typeof BUCKETS)[number] {
  if (predicted < -0.05) return "< −0.05";
  if (predicted <= 0) return "−0.05 to 0";
  if (predicted < 0.05) return "0 to 0.05";
  return "≥ 0.05";
}

const ratio = (xs: readonly BacktestEntry[]) => {
  const p = xs.reduce((a, x) => a + x.predicted, 0);
  return Math.abs(p) < 1e-12 ? null : xs.reduce((a, x) => a + x.realized, 0) / p;
};
const meanDiff = (xs: readonly BacktestEntry[]) =>
  xs.reduce((a, x) => a + x.realized - x.predicted, 0) / xs.length;

function ci(
  xs: readonly BacktestEntry[],
  stat: (s: BacktestEntry[]) => number | null,
  cfg: BacktestConfig,
) {
  if (xs.length < 2) return null;
  const rand = seededRandom(cfg.seed);
  const vals: number[] = [];
  for (let b = 0; b < cfg.resamples; b++) {
    const v = stat(xs.map(() => xs[Math.floor(rand() * xs.length)]));
    if (v !== null && Number.isFinite(v)) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] ?? NaN;
  return vals.length === 0 ? null : { lo: r4(q(0.025)), hi: r4(q(0.975)) };
}

function summary(xs: readonly BacktestEntry[], cfg: BacktestConfig) {
  if (xs.length === 0)
    return { n: 0, ratio: null, ratioCi: null, meanDiff: null, meanDiffCi: null };
  const rt = ratio(xs);
  return {
    n: xs.length,
    ratio: rt === null ? null : r4(rt),
    ratioCi: ci(xs, ratio, cfg),
    meanDiff: r4(meanDiff(xs)),
    meanDiffCi: ci(xs, meanDiff, cfg),
  };
}

/**
 * @param entries one per (contract, decision time) with a predicted and a realized EV per contract
 * @param cfg the saved configuration
 */
export function biasReport(
  entries: readonly BacktestEntry[],
  cfg: BacktestConfig,
  basis:
    | "before fees and execution costs"
    | "after fees and execution costs" = "before fees and execution costs",
) {
  const labels = [...new Set(entries.map((x) => x.label))].sort();
  return {
    basis,
    /** How many entries are labelled positive on this basis. */
    positive: entries.filter((x) => x.label === "positive").length,
    config: cfg,
    note:
      entries.length === 0 ? "no settled contract with a stored book at a decision time yet" : null,
    overall: summary(entries, cfg),
    byBucket: BUCKETS.map((bucket) => ({
      bucket,
      ...summary(
        entries.filter((x) => bucketOf(x.predicted) === bucket),
        cfg,
      ),
    })).filter((b) => b.n > 0),
    byLabel: labels.map((label) => ({
      label,
      ...summary(
        entries.filter((x) => x.label === label),
        cfg,
      ),
    })),
  };
}
