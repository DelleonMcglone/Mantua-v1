/**
 * Task 006 — Markdown formatting the scorecard reports share: numbers to a
 * fixed precision ("—" for missing), intervals, a table from a header and
 * rows, and the reliability and segment tables. Empty bins and small
 * segments stay in the tables, marked. Pure.
 */

import type { Bin } from "./reliability.ts";
import type { SegmentLine } from "./segments.ts";

/** A number to `d` decimals, "—" when missing. */
export const f = (v: number | null | undefined, d = 4): string =>
  v === null || v === undefined ? "—" : v.toFixed(d);
/** A share as a percentage to one decimal. */
export const pct = (v: number | null | undefined): string =>
  v === null || v === undefined ? "—" : `${(v * 100).toFixed(1)}%`;
/** An interval as [lo, hi]. */
export const ci = (c: readonly [number, number] | null | undefined, d = 4): string =>
  c ? `[${f(c[0], d)}, ${f(c[1], d)}]` : "—";
/** A mean with its interval. */
export const mci = (m: { mean: number; lo: number; hi: number } | null, d = 4): string =>
  m ? `${f(m.mean, d)} [${f(m.lo, d)}, ${f(m.hi, d)}]` : "—";

/** A Markdown table from a header and rows of cells. */
export function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

/** Reliability bins with counts, Wilson intervals and empty or small bins marked. */
export function binTable(bins: readonly Bin[]): string {
  return table(
    ["Forecast range", "Games", "Mean forecast", "Observed", "Wilson 95%", "Note"],
    bins.map((b) => [
      `${f(b.fromP, 2)}–${f(b.toP, 2)}`,
      String(b.n),
      f(b.meanP, 3),
      f(b.hitRate, 3),
      b.ci ? `[${f(b.ci.lo, 3)}, ${f(b.ci.hi, 3)}]` : "—",
      b.n === 0 ? "empty" : b.small ? "under 10 games" : "",
    ]),
  );
}

/** Segment lines with empty and small segments marked. */
export function segmentTable(lines: readonly SegmentLine[]): string {
  return table(
    ["Segment", "Games", "Brier", "Log loss", "Mean forecast", "Observed", "ECE", "Slope", "Note"],
    lines.map((s) => [
      s.name,
      String(s.n),
      f(s.brier),
      f(s.logLoss),
      f(s.meanP, 3),
      f(s.hitRate, 3),
      f(s.ece),
      f(s.slope, 2),
      s.n === 0 ? "no games" : s.small ? "small (under 30)" : "",
    ]),
  );
}
