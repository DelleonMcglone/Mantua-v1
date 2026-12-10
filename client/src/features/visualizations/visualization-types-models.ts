/**
 * Task 119 — the model kinds: one game's probability by model, and
 * Mantua's forecast record against what happened. Built by adapters from
 * validated tool results, like the kinds in visualization-types.ts.
 */
import type { Base } from "./visualization-types.ts";

/**
 * What a row is: the sportsbook consensus every other row is measured
 * against; the production slot's model; the Mantua score model shown in
 * its place; a model whose role the result did not state; or the
 * display-only blend of the model and the line.
 */
export type ModelRole = "baseline" | "production" | "score" | "model" | "blend";

export interface ModelRow {
  role: ModelRole;
  label: string;
  version: string | null;
  /** The analysed team to win, basis points. */
  bps: number;
  /** This row minus the baseline, in percentage points; null for the baseline. */
  gapPoints: number | null;
}

export interface ModelComparison extends Base {
  kind: "model_comparison";
  /** The team every row is the probability of. */
  outcome: string;
  rows: ModelRow[];
  /** Models that give no number here, and why, in words. */
  withheld: string[];
}

export interface CalibrationBand {
  fromBps: number;
  toBps: number;
  games: number;
  meanPredictedBps: number;
  observedBps: number;
  /** Too few games to read on its own. */
  thin: boolean;
}

/** How the paired Brier difference stands against chance. */
export type CalibrationVerdict = "better" | "worse" | "noise" | "too_few";

export interface Calibration extends Base {
  kind: "calibration";
  /** Settled games with a reference price: the sample of every figure. */
  games: number;
  minimumGames: number;
  /** False: the games are too few, and no plot or verdict is drawn. */
  sufficient: boolean;
  /** First and last kickoff of the scored games. */
  period: { from: string; to: string } | null;
  /** The league the record was narrowed to; null for every league. */
  league: string | null;
  versions: { version: string; games: number }[];
  bands: CalibrationBand[];
  /** Mean |predicted − observed| over the bands, percentage points. */
  calibrationErrorPoints: number | null;
  /** Both on the same games; lower is better. Null when the result gives neither. */
  brier: { model: number; baseline: number; verdict: CalibrationVerdict } | null;
  leftOut: { noReference: number; pending: number };
}

/** Task 119's kinds, as one member of the union. */
export type ModelVisualization = ModelComparison | Calibration;
