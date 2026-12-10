import { ANALYSIS, read, type Frame } from "./fixtures-visualizations.ts";
import { calibrationBand, calibrationResult } from "../src/features/visualizations/fixtures.ts";

/**
 * Task 119 — scripted tool results for the model comparison and the
 * calibration chart, shaped like the server's. Illustrative values only;
 * deterministic, no ledger is read.
 */

/** 60 settled games in three bands; the difference is within the noise. */
export const CALIBRATION = calibrationResult();

/** Twelve settled games: fewer than the thirty a chart needs. */
export const CALIBRATION_THIN = calibrationResult({
  sufficient: false,
  games: 12,
  bins: [calibrationBand(6000, 12, 6667)],
  versions: [{ version: "a1b2c3", games: 12 }],
  brier: { games: 12, model: 0.21, baseline: 0.22, difference: null, label: "too few to judge" },
  leftOut: { noReference: 0, pending: 9 },
});

/**
 * The Eagles analysis with the score model shown, the blend enabled and a
 * shadow model running. The shadow number below must never reach the page.
 */
export const ANALYSIS_MODELS = {
  ...ANALYSIS,
  production: { source: "model", model: "v_adjustments", version: "task-004+0f45", role: "score" },
  probabilities: {
    marketHomeBps: 6400,
    calibratedHomeBps: 6610,
    calibrationVersion: "shrink-0.5",
    teamStrengthState: "shadow",
    teamStrengthCandidateHomeBps: 7130,
  },
};

/** "How accurate is Mantua?" in the Analyst chat: the record, then one game's models. */
export const RECORD_FRAMES: Frame[] = [
  { type: "text", delta: "Reading the forecast record. " },
  ...read("c1", "mantua_forecast_calibration", CALIBRATION),
  ...read("c2", "mantua_analyze_market", ANALYSIS_MODELS),
  { type: "text", delta: "Sixty settled games cannot tell Mantua from the reference price." },
  { type: "done" },
];

/** The same question with too few settled games. */
export const THIN_RECORD_FRAMES: Frame[] = [
  ...read("c1", "mantua_forecast_calibration", CALIBRATION_THIN),
  { type: "text", delta: "Twelve settled games are too few to judge." },
  { type: "done" },
];
