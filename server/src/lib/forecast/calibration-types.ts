/**
 * Task 119 — the shape of Mantua's forecast record as the chats receive it
 * (`mantua_forecast_calibration`), and what the agent may do with it.
 */
import type { Interval, NoiseLabel } from "../season/types.ts";

/** The optional narrowing of the record. */
export interface CalibrationScope {
  league?: string | undefined;
}

export interface CalibrationBand {
  fromBps: number;
  toBps: number;
  games: number;
  meanPredictedBps: number;
  /** How often the home team won in this band, basis points. */
  observedBps: number;
  /** Fewer than ten games: too few to read on its own. */
  thin: boolean;
}

export interface CalibrationRecord {
  status: "ok";
  generatedAt: string;
  scope: { league: string | null };
  /** Whose forecasts these are, and whose they are not. */
  model: string;
  /** First and last kickoff of the scored games. */
  period: { from: string; to: string } | null;
  /** Settled games with a reference price: the sample every figure is on. */
  games: number;
  leftOut: { noReference: number; pending: number };
  versions: { version: string; games: number }[];
  sufficient: boolean;
  minimumGames: number;
  minimumGamesPerBand: number;
  bins: CalibrationBand[];
  /** Mean |predicted − observed| across bands, weighted by games. */
  calibrationErrorBps: number | null;
  brier: {
    games: number;
    model: number | null;
    baseline: number | null;
    /** Model minus baseline, per game; negative favours the model. */
    difference: Interval | null;
    label: NoiseLabel;
  };
  perspective: string;
  baseline: string;
  use: string;
}

/** What the agent may and may not do with the result. */
/** Whose record the ledger is: stated with every result, so it is never taken for another model's. */
export const CALIBRATION_MODEL =
  "The forecasts Mantua's own estimator made in the chats and on market pages. A model served from stored forecasts, such as the Mantua score model, is scored separately and is not in this record; neither are shadow models.";

export const CALIBRATION_USE =
  "A record of past forecasts, not a prediction and never a pick. Quote the games and the period with every figure. 'too few to judge' and 'within the noise' mean no conclusion: never say Mantua beats the market from them. A thin band has too few games to read on its own.";
