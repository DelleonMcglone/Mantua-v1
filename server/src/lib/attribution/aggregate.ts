/**
 * Task 025 — report cards aggregated. Groupings: call type, signal,
 * factor, venue, week, season, size bucket, liquidity label, robustness
 * label, thesis review label and process grade. A label that does not
 * exist is "none"; the Task 009 factor behind an edge is not stored with
 * a trade, so every trade's factor is "unattributed". Each group's
 * attribution still sums to its realized P&L. Pure.
 */

import { num } from "../pnl/dec.ts";
import type { ReportCard } from "./card.ts";
import { attribute, PART_NAMES, total } from "./identity.ts";
import type { Trade } from "./types.ts";

export const GROUPINGS = [
  "callType",
  "previewCall",
  "signal",
  "factor",
  "venue",
  "week",
  "season",
  "sizeBucket",
  "liquidity",
  "robustness",
  "reviewLabel",
  "grade",
] as const;
export type Grouping = (typeof GROUPINGS)[number];

const sizeBucket = (contracts: number): string =>
  contracts < 50
    ? "under 50"
    : contracts < 200
      ? "50–199"
      : contracts < 1000
        ? "200–999"
        : "1000 or more";

/** The value of a trade under a grouping. */
export function labelOf(t: Trade, c: ReportCard, g: Grouping): string {
  const e = t.entry;
  if (g === "callType") return e?.call ?? "none";
  if (g === "previewCall")
    return t.preview
      ? t.preview.againstCall
        ? "against the call"
        : "with the call"
      : "no preview";
  if (g === "signal") return e?.signal ?? "none";
  if (g === "factor") return "unattributed";
  if (g === "venue") return t.venue;
  if (g === "week") return t.week;
  if (g === "season") return t.season;
  if (g === "sizeBucket") return sizeBucket(num(t.quantity));
  if (g === "liquidity") return e?.liquidity ?? "none";
  if (g === "robustness") return e?.robustness ?? "none";
  if (g === "reviewLabel") return t.thesis?.reviewLabel ?? "none";
  return c.process.grade;
}

/** @param rows each trade with its report card @param g the grouping */
export function aggregate(rows: readonly { t: Trade; c: ReportCard }[], g: Grouping) {
  return [...new Set(rows.map((r) => labelOf(r.t, r.c, g)))].sort().map((group) => {
    const mine = rows.filter((r) => labelOf(r.t, r.c, g) === group);
    const a = total(mine.map((r) => attribute(r.t)));
    const clv = mine.flatMap((r) => (r.c.clv.venue === null ? [] : [r.c.clv.venue]));
    return {
      group,
      trades: mine.length,
      won: mine.filter((r) => r.c.outcome === "won").length,
      attribution: Object.fromEntries(PART_NAMES.map((k) => [k, num(a[k])])),
      realized: num(a.realized),
      meanClv: clv.length
        ? Math.round((clv.reduce((s, x) => s + x, 0) / clv.length) * 1e4) / 1e4
        : null,
      clvValues: clv,
      grades: Object.fromEntries(
        ["A", "B", "C", "D", "ungraded"].map((x) => [
          x,
          mine.filter((r) => r.c.process.grade === x).length,
        ]),
      ),
    };
  });
}
