/**
 * Task 007 — the segment map as a Markdown table: every tested cell with
 * its combination gain, paired loss, adjusted values and reading; cells
 * below 30 games are counted, not tested. Pure.
 */

import { f, table } from "../calibration/md-kit.ts";
import type { SegmentCell } from "./segment-map.ts";

/** The segment map: tested cells with their reading; untested ones counted. */
export function segmentTable(cells: readonly SegmentCell[]): string {
  const tested = cells.filter((c) => c.reading !== "too few games");
  const small = cells.length - tested.length;
  return [
    table(
      [
        "Candidate",
        "Decision",
        "Segment",
        "Value",
        "Games",
        "Combination gain (q)",
        "Model − market (q)",
        "Reading",
      ],
      tested.map((c) => [
        c.model,
        c.mode,
        c.segment,
        c.value,
        String(c.n),
        c.gain ? `${f(c.gain.mean)} (${f(c.gain.q, 3)})` : "—",
        c.paired ? `${f(c.paired.mean)} (${f(c.paired.q, 3)})` : "—",
        c.reading === "—" ? "—" : `**${c.reading}**`,
      ]),
    ),
    ``,
    `${String(small)} segment cells had fewer than 30 games with a market and were not tested.`,
  ].join("\n");
}
