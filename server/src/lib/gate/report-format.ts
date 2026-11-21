/**
 * Task 011 — formatting for the Stage 1 report: signed numbers, intervals,
 * links to a run file (with a pointer into it), and Markdown tables. Pure.
 */

import type { Source } from "./report-types.ts";

/** A number with `d` decimals and a typographic minus. */
export function num(x: number | null | undefined, d = 4): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "—";
  const s = Math.abs(x).toFixed(d);
  return x < 0 && Number(s) !== 0 ? `−${s}` : s;
}

export const ci = (lo: number, hi: number, d = 4) => `[${num(lo, d)}, ${num(hi, d)}]`;

export const est = (mean: number, lo: number, hi: number, d = 4) =>
  `${num(mean, d)} ${ci(lo, hi, d)}`;

/** A link to a run file, with an optional JSON pointer (e.g. `lines[3]`). */
export const link = (s: Source, pointer = "") =>
  `[${s.runId}](${s.path})${pointer ? ` \`${pointer}\`` : ""}`;

export function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  if (!rows.length) return "";
  const line = (r: readonly string[]) => `| ${r.map((c) => c.replace(/\|/g, "/")).join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}

export const WITHHELD = "withheld";

/** Thousands separators for counts. */
export const count = (n: number) => n.toLocaleString("en-US");
