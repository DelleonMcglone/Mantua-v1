/**
 * Task 119 — scripted results for the forecast-record chart: a
 * `mantua_forecast_calibration` payload in the shape the server returns,
 * and a turn that reads it before an analysis.
 */
import { ANALYSIS, read } from "./fixtures-visualizations.ts";

type Frame = Record<string, unknown>;

const calibrationBin = (
  fromBps: number,
  count: number,
  meanPredictedBps: number | null,
  hitRateBps: number | null,
) => ({ fromBps, toBps: fromBps + 1000, count, meanPredictedBps, hitRateBps, enough: count >= 30 });

/** A `mantua_forecast_calibration` result: 56 settled forecasts, one full band. */
export const CALIBRATION = {
  status: "ok",
  generatedAt: "2026-12-10T05:00:00.000Z",
  league: "nfl",
  modelVersion: null,
  period: { from: "2026-11-01T18:00:00.000Z", to: "2026-12-06T18:00:00.000Z" },
  sample: { games: 56, matched: 56, pending: 3, minPerBand: 30, minToCompare: 100 },
  scores: {
    n: 56,
    mantuaBrier: 0.198,
    referenceBrier: 0.178,
    difference: { value: 0.02, lo: -0.011, hi: 0.052 },
    label: "too few to judge",
  },
  bins: [
    calibrationBin(3000, 14, 3520, 2857),
    calibrationBin(5000, 0, null, null),
    calibrationBin(6000, 31, 6450, 6129),
    calibrationBin(7000, 11, 7400, 8182),
  ],
  modelVersions: [{ version: "9f3c2a71b04de685", games: 56 }],
  note: "Mantua's own forecasts, logged before kickoff and scored after the game.",
};

/** A calibration turn: the record, then an analysis whose model row carries its version. */
export const CALIBRATION_FRAMES: Frame[] = [
  { type: "text", delta: "Here is how the forecasts have held up. " },
  ...read("c1", "mantua_forecast_calibration", CALIBRATION),
  ...read("c2", "mantua_analyze_market", ANALYSIS),
  { type: "text", delta: "The sample is still too small to compare the two scores." },
  { type: "done" },
];
