/**
 * Task 116 — the numbers and scales the visualization components share:
 * how a probability, a gap and a time are written, the zoomed axis of a
 * pricing row, and the history ranges a series can honestly offer. Pure.
 */
import type { HistorySeries } from "./visualization-types.ts";

/** Basis points as a percentage: 6400 → "64.0%". */
export const pct = (bps: number): string => `${(bps / 100).toFixed(1)}%`;

/** A probability held as a fraction, as a percentage: 0.64 → "64.0%". */
export const percent = (price: number): string => pct(Math.round(price * 10_000));

/** A signed gap in percentage points: 6.2 → "+6.2 pp", −2.4 → "−2.4 pp". */
export const pp = (points: number): string =>
  `${points > 0 ? "+" : points < 0 ? "−" : ""}${Math.abs(points).toFixed(1)} pp`;

/** A value with its sign spelled with a true minus: −3.5 → "−3.5". */
export const signedValue = (value: number, decimals: number): string =>
  `${value < 0 ? "−" : ""}${Math.abs(value).toFixed(decimals)}`;

/** "Dec 9, 9:00 PM" in the reader's zone, or null for no time. */
export function asOfLabel(iso: string | null): string | null {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "Dec 9, 2026" in the reader's zone, or null for no date. */
export function dayLabel(iso: string | null): string | null {
  const ms = iso === null ? NaN : Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The axis of one pricing row: zoomed to its quotes, padded, never tighter
 * than ten points, so quotes a point apart are told apart and the ends
 * are labelled.
 * @param values the row's prices, basis points
 * @returns the axis ends in basis points, or null with no price
 */
export function zoomAxis(values: readonly number[]): { lo: number; hi: number } | null {
  if (values.length === 0) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max(200, (1000 - (max - min)) / 2);
  return {
    lo: Math.max(0, Math.floor((min - pad) / 100) * 100),
    hi: Math.min(10_000, Math.ceil((max + pad) / 100) * 100),
  };
}

/** Where a value sits on an axis, 0 to 100. */
export const position = (value: number, axis: { lo: number; hi: number }): number =>
  axis.hi === axis.lo ? 50 : ((value - axis.lo) / (axis.hi - axis.lo)) * 100;

export type HistoryRange = "6H" | "24H" | "7D" | "All";
const RANGE_MS: Record<Exclude<HistoryRange, "All">, number> = {
  "6H": 6 * 3_600_000,
  "24H": 24 * 3_600_000,
  "7D": 7 * 86_400_000,
};

const times = (series: readonly HistorySeries[]): number[] =>
  series.flatMap((s) => s.points.map((p) => Date.parse(p.t)));

/**
 * The ranges the observations support: a range is offered only when the
 * data starts before it, so choosing it changes what is shown, and only
 * when every observation is drawn (a series sent as its first and last
 * point has nothing honest to zoom into). "All" is always there. Measured
 * back from the latest observation, never from now.
 */
export function availableRanges(series: readonly HistorySeries[]): HistoryRange[] {
  const ms = times(series);
  if (ms.length === 0 || series.some((s) => s.observations > s.points.length)) return ["All"];
  const span = Math.max(...ms) - Math.min(...ms);
  const narrower = (Object.keys(RANGE_MS) as Exclude<HistoryRange, "All">[]).filter(
    (r) => span > RANGE_MS[r],
  );
  return [...narrower, "All"];
}

/** The observations inside a range, counted back from the latest one. */
export function inRange(series: readonly HistorySeries[], range: HistoryRange): HistorySeries[] {
  if (range === "All") return [...series];
  const ms = times(series);
  if (ms.length === 0) return [...series];
  const from = Math.max(...ms) - RANGE_MS[range];
  return series.map((s) => ({ ...s, points: s.points.filter((p) => Date.parse(p.t) >= from) }));
}

/** Last minus first observation, in percentage points; null with fewer than two. */
export function changePoints(s: HistorySeries): number | null {
  const first = s.points.at(0);
  const last = s.points.at(-1);
  if (!first || !last || s.points.length < 2) return null;
  return Math.round((last.price - first.price) * 1000) / 10;
}
