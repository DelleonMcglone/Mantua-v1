/**
 * Task 003 (D-154) — a logit calibration layer over any forecaster.
 *
 * The estimator's fault on 2025 is timidity (calibration slope 1.6, mean
 * |p − ½| 0.095 against the market's 0.168): it under-rates favourites
 * more the stronger they are. The fix is a stretch on the logit scale,
 * p' = σ(intercept + slope · logit p), with slope and intercept fitted by
 * logistic regression on the forecaster's own forecasts for the declared
 * TRAINING seasons at the same decision time, so the test season never
 * informs the fit. `CalibratedForecaster` is the wrapped forecaster the
 * harness scores; `applyLogitCalibration` is the one function production
 * reuses. Pure apart from the inner forecaster's calls.
 */

import { calibrationFit } from "../calibration/logistic.ts";
import { type BenchGame, type Forecast, type Forecaster, outcomeOf } from "./forecaster.ts";
import { decisionTime, type Decision } from "./harness.ts";
import { LOG_LOSS_EPS } from "../calibration/scores.ts";
import type { Split } from "./oos.ts";

export interface LogitCalibration {
  slope: number;
  intercept: number;
}

export interface FittedCalibration extends LogitCalibration {
  /** Training games the fit rests on. */
  n: number;
}

const clip = (p: number): number => Math.min(1 - LOG_LOSS_EPS, Math.max(LOG_LOSS_EPS, p));

/** p' = σ(intercept + slope · logit p). Slope 1, intercept 0 is the identity. */
export function applyLogitCalibration(p: number, c: LogitCalibration): number {
  const q = clip(p);
  const z = c.intercept + c.slope * Math.log(q / (1 - q));
  return 1 / (1 + Math.exp(-z));
}

/**
 * Fit the stretch on the training seasons' games with a binary outcome.
 * @returns the fit, or null when no training game can be scored
 */
export async function fitCalibrationOnSeasons(
  games: readonly BenchGame[],
  inner: Forecaster,
  split: Split,
  decision: Decision,
): Promise<FittedCalibration | null> {
  const pairs: { p: number; y: 0 | 1 }[] = [];
  for (const g of games) {
    if (!split.trainSeasons.includes(g.season)) continue;
    const y = outcomeOf(g);
    if (y === null) continue;
    const f = await inner.predict(g.gameId, decisionTime(g, decision));
    if (f) pairs.push({ p: f.pHomeWin, y });
  }
  const fit = calibrationFit(pairs);
  return fit ? { slope: fit.slope, intercept: fit.intercept, n: pairs.length } : null;
}

export class CalibratedForecaster implements Forecaster {
  readonly source: string;
  readonly version: string;
  private readonly inner: Forecaster;
  private readonly fit: LogitCalibration;

  constructor(inner: Forecaster, fit: LogitCalibration, trainSeasons: readonly number[]) {
    this.inner = inner;
    this.fit = fit;
    this.source = `${inner.source}+logit-calibration`;
    this.version = `${inner.version}+cal(slope=${fit.slope.toFixed(3)},intercept=${fit.intercept.toFixed(3)};train=${trainSeasons.join(",")})`;
  }

  async predict(gameId: string, asOf: number): Promise<Forecast | null> {
    const raw = await this.inner.predict(gameId, asOf);
    if (!raw) return null;
    return {
      pHomeWin: applyLogitCalibration(raw.pHomeWin, this.fit),
      asOf: raw.asOf,
      source: this.source,
      metadata: { ...raw.metadata, rawPHomeWin: raw.pHomeWin, calibration: this.fit },
    };
  }
}
