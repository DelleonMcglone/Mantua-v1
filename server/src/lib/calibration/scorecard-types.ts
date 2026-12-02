/**
 * Task 006 — the scorecard's shape (schema "calibration-scorecard/1"): the
 * per-game input row and every field `buildScorecard` fills. A change to
 * a field's meaning bumps the schema string, so stored run.json files stay
 * readable. Types only.
 */

import type { MeanCi } from "./bootstrap.ts";
import type { Decomposition } from "./decomposition.ts";
import type { Bin, Sharpness } from "./reliability.ts";
import type { Drift, TimedPair, Window } from "./rolling.ts";
import type { SegmentLine } from "./segments.ts";
import type { SpiegelhalterTest } from "./spiegelhalter.ts";
import type { CalibrationVerdict } from "./verdict.ts";

export const SCORECARD_SCHEMA = "calibration-scorecard/1";

export interface GameForecast extends TimedPair {
  gameId: string;
  /** The market's home-win probability on this game at the same decision time, or null. */
  pMarket: number | null;
  /** The home-win rate of the seasons before this one (the base-rate forecaster), or null. */
  pBase: number | null;
  segments: Readonly<Record<string, string | null>>;
}

export interface ScorecardMeta {
  forecaster: string;
  version: string;
  kind: string;
  decision: string;
  source: "backtest" | "live";
  seasons: number[];
  market: string;
}

export type Ci = [number, number] | null;
export interface Estimate {
  value: number | null;
  ci: Ci;
}
export interface Skill {
  n: number;
  brierSkill: number | null;
  logLossSkill: number | null;
  /** Mean per-game loss difference, forecaster − reference (negative: forecaster better). */
  deltaBrier: MeanCi | null;
  deltaLogLoss: MeanCi | null;
}

export interface BinnedCalibration {
  bins: Bin[];
  /** Count-weighted mean gap, with its bootstrap interval. */
  ece: Estimate;
  /** Largest gap among bins of at least MIN_BIN_N games. */
  mce: number | null;
  /** Non-empty bins under MIN_BIN_N games (left out of MCE). */
  smallBins: number;
}

export interface Scorecard {
  schema: typeof SCORECARD_SCHEMA;
  meta: ScorecardMeta;
  n: number;
  seed: number;
  resamples: number;
  brier: Estimate;
  logLoss: Estimate & { clipped: number };
  accuracy: number | null;
  auc: Estimate;
  decomposition: { exact: Decomposition | null; fixedBins: Decomposition | null };
  skill: { market: Skill; baseRate: Skill };
  /** Both binning methods: ten fixed-width bins and ten equal-count bins. */
  reliability: { fixed: BinnedCalibration; quantile: BinnedCalibration };
  slope: Estimate & { fisherCi: Ci };
  intercept: Estimate & { fisherCi: Ci };
  spiegelhalter: SpiegelhalterTest | null;
  sharpness: Sharpness;
  segments: Record<string, SegmentLine[]>;
  rolling: { windows: Window[]; drift: Drift };
  verdict: CalibrationVerdict;
}
