/**
 * Task 007 — where each candidate adds information and where the market
 * is more reliable. For every candidate × decision time × segment value
 * with at least `MIN_SEGMENT_TEST` regular-season games with a market:
 * the combination gain (blend fitted on development seasons) and the
 * paired loss against the market, each with its p-value. All of them form
 * one Benjamini–Hochberg family, separate from the verdict family. A cell
 * reads "model adds" when the gain survives (mean < 0), "market more
 * reliable" when the paired loss survives (mean > 0), else "—". Smaller
 * segments are listed with their count and not tested. Pure.
 */

import type { GameForecast } from "../calibration/scorecard.ts";
import { combinationGain, pairedVsMarket, type Combination, type Opts } from "./combination.ts";
import { isRegular, marketRows } from "./evaluate.ts";
import { benjaminiHochberg } from "./fdr.ts";

export const MIN_SEGMENT_TEST = 30;
export const MAP_SEGMENTS = [
  "favourite band (market)",
  "QB change",
  "injury load",
  "short rest",
  "stage",
] as const;

export interface SegmentCell {
  model: string;
  mode: string;
  segment: string;
  value: string;
  n: number;
  gain: { mean: number; p: number; q: number } | null;
  paired: { mean: number; p: number; q: number } | null;
  reading: "model adds" | "market more reliable" | "—" | "too few games";
}

export interface CellInput {
  model: string;
  mode: string;
  rows: GameForecast[];
  combination: Combination | null;
}

export function segmentMap(inputs: readonly CellInput[], opts: Opts, alpha = 0.05): SegmentCell[] {
  const cells: SegmentCell[] = [];
  for (const c of inputs)
    for (const segment of MAP_SEGMENTS) {
      const values = [
        ...new Set(
          c.rows.map((r) => r.segments[segment]).filter((v): v is string => typeof v === "string"),
        ),
      ].sort();
      for (const value of values) {
        const rows = marketRows(
          c.rows.filter((r) => isRegular(r) && r.segments[segment] === value),
        );
        const tested = rows.length >= MIN_SEGMENT_TEST;
        const g =
          tested && c.combination ? combinationGain(rows, c.combination, opts).logLoss : null;
        const p = tested ? pairedVsMarket(rows, opts).logLoss : null;
        cells.push({
          model: c.model,
          mode: c.mode,
          segment,
          value,
          n: rows.length,
          gain: g ? { mean: g.mean, p: g.p, q: 1 } : null,
          paired: p ? { mean: p.mean, p: p.p, q: 1 } : null,
          reading: tested ? "—" : "too few games",
        });
      }
    }
  const refs = cells.flatMap((c) =>
    [c.gain, c.paired].filter((x): x is NonNullable<typeof x> => x !== null),
  );
  benjaminiHochberg(refs.map((r) => r.p)).forEach((q, i) => {
    refs[i].q = q;
  });
  for (const c of cells) {
    if (c.reading === "too few games") continue;
    if (c.gain && c.gain.q <= alpha && c.gain.mean < 0) c.reading = "model adds";
    else if (c.paired && c.paired.q <= alpha && c.paired.mean > 0)
      c.reading = "market more reliable";
  }
  return cells;
}
