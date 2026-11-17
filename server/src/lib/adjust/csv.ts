/**
 * Task 004 — nflverse CSV files as records, keyed by header name. Every
 * value stays a string; callers parse what they need and treat "", "NA"
 * as missing. Pure; the caller supplies the text.
 */

import { parseCsvLine } from "../forecast/nflverse.ts";

/**
 * @param text the whole file
 * @returns one record per data line, header names as keys
 */
export function readCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  const header = parseCsvLine(lines[0] ?? "");
  return lines.slice(1).map((line) => {
    const f = parseCsvLine(line);
    const r: Record<string, string> = {};
    header.forEach((h, i) => (r[h] = f[i] ?? ""));
    return r;
  });
}

/** A numeric field, or null for "", "NA" or anything non-finite. */
export function num(v: string | undefined): number | null {
  if (v === undefined || v === "" || v === "NA") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A text field, or null for "" and "NA". */
export const str = (v: string | undefined): string | null => (v && v !== "NA" ? v : null);
