/**
 * Task 003 (D-155) — the ablation runner behind the root-cause diagnosis.
 *
 * For a set of estimator weight overrides, score every finished game of
 * each season at the decision time with results-only facts and report per
 * season: games, Brier, calibration slope, mean |p − ½| (sharpness), the
 * home residual (home win rate minus mean home probability), and the share
 * of games where the final estimate sits at the 5%/95% clamp. Nothing is
 * fitted here, so no split is needed: an ablation moves one knob and shows
 * what the knob does. Pure apart from the forecaster's calls.
 */

import { calibrationFit } from "../calibration/logistic.ts";
import { type BenchGame, type Forecaster, outcomeOf } from "./forecaster.ts";
import { decisionTime, type Decision } from "./harness.ts";
import { brier, type Pair } from "../calibration/scores.ts";

export interface SeasonDiagnostic {
  season: number;
  n: number;
  brier: number | null;
  slope: number | null;
  sharpness: number | null;
  /** Mean outcome − mean forecast for the home side; 0 is unbiased. */
  homeResidual: number | null;
  /** Share of forecasts at the estimator's clamp (0.05 or 0.95). */
  clampedShare: number | null;
}

/** Score one forecaster per season at the decision time. */
export async function diagnoseBySeason(
  games: readonly BenchGame[],
  model: Forecaster,
  seasons: readonly number[],
  decision: Decision,
): Promise<SeasonDiagnostic[]> {
  const out: SeasonDiagnostic[] = [];
  for (const season of seasons) {
    const pairs: Pair[] = [];
    for (const g of games) {
      const y = outcomeOf(g);
      if (g.season !== season || y === null) continue;
      const f = await model.predict(g.gameId, decisionTime(g, decision));
      if (f) pairs.push({ p: f.pHomeWin, y });
    }
    const n = pairs.length;
    out.push({
      season,
      n,
      brier: brier(pairs),
      slope: calibrationFit(pairs)?.slope ?? null,
      sharpness: n ? pairs.reduce((s, q) => s + Math.abs(q.p - 0.5), 0) / n : null,
      homeResidual: n ? pairs.reduce((s, q) => s + (q.y - q.p), 0) / n : null,
      clampedShare: n ? pairs.filter((q) => q.p <= 0.05 || q.p >= 0.95).length / n : null,
    });
  }
  return out;
}

/** A weighted mean across seasons, by games, for the summary column. */
export function pooled(
  rows: readonly SeasonDiagnostic[],
  key: "brier" | "slope" | "sharpness" | "homeResidual" | "clampedShare",
): number | null {
  const kept = rows.filter((r) => r[key] !== null && r.n > 0);
  const n = kept.reduce((s, r) => s + r.n, 0);
  return n === 0 ? null : kept.reduce((s, r) => s + (r[key] as number) * r.n, 0) / n;
}
