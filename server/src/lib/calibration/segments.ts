/**
 * Task 006 — calibration by segment: Brier, log loss, mean forecast,
 * observed home-win rate, ECE and (from `MIN_SEGMENT_N` games) the
 * calibration slope, for any grouping the caller names (season, the
 * forecast's favourite band, stage of season, QB change, …). Segments in a
 * given order are always listed, empty ones with n 0; a segment under
 * `MIN_SEGMENT_N` is flagged `small`, never hidden. Pure.
 */

import { calibrationFit } from "./logistic.ts";
import { expectedCalibrationError } from "./reliability.ts";
import { brier, logLoss, type Pair } from "./scores.ts";

export const MIN_SEGMENT_N = 30;

export interface SegmentLine {
  name: string;
  n: number;
  small: boolean;
  brier: number | null;
  logLoss: number | null;
  meanP: number | null;
  hitRate: number | null;
  ece: number | null;
  slope: number | null;
}

export const FAVOURITE_BANDS = ["50–60", "60–70", "70–80", "80+"] as const;

/** The band of the forecast's own favourite probability, max(p, 1 − p). */
export function favouriteBand(p: number): (typeof FAVOURITE_BANDS)[number] {
  const f = Math.max(p, 1 - p);
  return f < 0.6 ? "50–60" : f < 0.7 ? "60–70" : f < 0.8 ? "70–80" : "80+";
}

/** Which side the forecast favours; exactly 0.5 is "even". */
export const favouriteSide = (p: number): string =>
  p > 0.5 ? "home favourite" : p < 0.5 ? "away favourite" : "even";

/** Labels every scorecard row carries, whatever its source (backtest or live). */
export function baseSegments(
  season: number,
  p: number,
  pMarket: number | null,
): Record<string, string | null> {
  return {
    season: String(season),
    "favourite band (forecast)": favouriteBand(p),
    "favourite band (market)": pMarket === null ? null : favouriteBand(pMarket),
    "favourite side (forecast)": favouriteSide(p),
  };
}

function line(name: string, rows: readonly Pair[]): SegmentLine {
  const n = rows.length;
  return {
    name,
    n,
    small: n < MIN_SEGMENT_N,
    brier: brier(rows),
    logLoss: logLoss(rows),
    meanP: n ? rows.reduce((s, r) => s + r.p, 0) / n : null,
    hitRate: n ? rows.reduce((s, r) => s + r.y, 0) / n : null,
    ece: expectedCalibrationError(rows),
    slope: n >= MIN_SEGMENT_N ? (calibrationFit(rows)?.slope ?? null) : null,
  };
}

/**
 * @param key the segment of a row, or null to leave it out
 * @param order segments always listed, in this order; others follow in first-seen order
 */
export function segmentScores<T extends Pair>(
  rows: readonly T[],
  key: (r: T) => string | null,
  order: readonly string[] = [],
): SegmentLine[] {
  const groups = new Map<string, T[]>(order.map((o) => [o, []]));
  for (const r of rows) {
    const k = key(r);
    if (k !== null) groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups].map(([name, g]) => line(name, g));
}
