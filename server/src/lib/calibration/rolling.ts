/**
 * Task 006 — calibration over time, and when to raise a drift alert.
 *
 * Forecasts in kickoff order are cut into non-overlapping windows of
 * `size` games (100 by default; a trailing window is kept when it holds at
 * least half that). Each window gets its Brier score, ECE and calibration
 * slope. Drift rule: a window breaches when its slope sits outside the
 * baseline slope ± 0.5, or its ECE exceeds the baseline ECE + 0.05; three
 * consecutive breaches raise the alert. The baseline comes from the
 * backtest (`driftBaseline`): its pooled slope, and the MEAN ECE OF ITS
 * WINDOWS — a 100-game ECE is inflated by noise (≈ 0.08 for a perfectly
 * calibrated forecaster), so it is only comparable with windows of the
 * same size. Simulated false-alarm rate for a calibrated forecaster: under
 * 5% per five seasons (tested). A window whose slope cannot be fitted is
 * not a breach on slope. Pure.
 */

import { calibrationFit } from "./logistic.ts";
import { expectedCalibrationError } from "./reliability.ts";
import { brier, type Pair } from "./scores.ts";

export interface TimedPair extends Pair {
  season: number;
  kickoffMs: number;
}

export interface Window {
  index: number;
  season: number;
  n: number;
  endKickoffMs: number;
  brier: number | null;
  ece: number | null;
  slope: number | null;
}

export const WINDOW_SIZE = 100;

/**
 * @param rows forecasts with outcomes and kickoff times
 * @param size games per window
 * @returns windows in kickoff order with Brier, ECE and slope
 */
export function rollingWindows(rows: readonly TimedPair[], size = WINDOW_SIZE): Window[] {
  const sorted = [...rows].sort((a, b) => a.kickoffMs - b.kickoffMs);
  const out: Window[] = [];
  for (let from = 0; from < sorted.length; from += size) {
    const w = sorted.slice(from, from + size);
    if (w.length < size / 2) break;
    const last = w[w.length - 1];
    out.push({
      index: out.length,
      season: last.season,
      n: w.length,
      endKickoffMs: last.kickoffMs,
      brier: brier(w),
      ece: expectedCalibrationError(w),
      slope: calibrationFit(w)?.slope ?? null,
    });
  }
  return out;
}

export interface DriftRule {
  slopeBand: number;
  eceMargin: number;
  consecutive: number;
}

export const DRIFT_RULE: DriftRule = { slopeBand: 0.5, eceMargin: 0.05, consecutive: 3 };

export interface Drift {
  rule: DriftRule;
  baseline: { slope: number | null; ece: number | null };
  breaches: boolean[];
  alert: boolean;
  /** Index of the window that completed the first run of breaches. */
  firstAlertWindow: number | null;
}

/** The drift baseline from a backtest: pooled slope, mean window ECE. */
export function driftBaseline(windows: readonly Window[], slope: number | null): Drift["baseline"] {
  const eces = windows.flatMap((w) => (w.ece === null ? [] : [w.ece]));
  return { slope, ece: eces.length ? eces.reduce((a, b) => a + b, 0) / eces.length : null };
}

/** @returns per-window breaches and whether (and where) the alert fired */
export function driftAlert(
  windows: readonly Window[],
  baseline: { slope: number | null; ece: number | null },
  rule: DriftRule = DRIFT_RULE,
): Drift {
  const breaches = windows.map(
    (w) =>
      (w.slope !== null &&
        baseline.slope !== null &&
        Math.abs(w.slope - baseline.slope) > rule.slopeBand) ||
      (w.ece !== null && baseline.ece !== null && w.ece > baseline.ece + rule.eceMargin),
  );
  let run = 0;
  const firstAlertWindow = breaches.findIndex((b) => {
    run = b ? run + 1 : 0;
    return run >= rule.consecutive;
  });
  return {
    rule,
    baseline,
    breaches,
    alert: firstAlertWindow >= 0,
    firstAlertWindow: firstAlertWindow >= 0 ? firstAlertWindow : null,
  };
}
