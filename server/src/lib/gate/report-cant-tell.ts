/**
 * Task 011 — the "where we can't tell yet" section of the Stage 1 report:
 * vault lines without a conclusion, segment cells untested (under 30 games,
 * evaluation plan §7) or without an FDR-significant difference, grouped by
 * segment, and the prospective targets with the plan's time estimates. Pure.
 */

import { ADDS, MARKET } from "./report-rows.ts";
import { count, link, table } from "./report-format.ts";
import type { PowerNeed, Source, VaultRun } from "./report-types.ts";

/** Evaluation plan §7: segment cells under this many games are counted, not tested. */
export const SEGMENT_MIN = 30;

export function cantTellSection(
  run: VaultRun,
  power: Source & { needed: readonly PowerNeed[] },
): string {
  const open = run.lines.flatMap((l, i) =>
    l.adjusted.verdict !== MARKET && l.adjusted.verdict !== ADDS ? [i] : [],
  );
  const groups = new Map<
    string,
    { segment: string; value: string; reading: string; cells: number; models: Set<string> }
  >();
  for (const c of run.segmentMap) {
    if (c.reading !== "too few games" && c.reading !== "—") continue;
    const k = `${c.segment}|${c.value}|${c.reading}`;
    const g = groups.get(k) ?? {
      segment: c.segment,
      value: c.value,
      reading: c.reading,
      cells: 0,
      models: new Set(),
    };
    g.cells += 1;
    g.models.add(c.model);
    groups.set(k, g);
  }
  const reading = (r: string) =>
    r === "—"
      ? "tested, no FDR-significant difference"
      : `too few games (under ${String(SEGMENT_MIN)}, not tested)`;
  return [
    "## Where we can't tell yet",
    `- **Vault lines without a conclusion** ("no measurable information" or "insufficient data"): ${String(open.length)} of ${String(run.lines.length)} (${link(run, "lines[*].adjusted.verdict")}).`,
    table(
      ["Segment", "Value", "Reading", "Cells", "Models", "Source"],
      [...groups.values()].map((g) => [
        g.segment,
        g.value,
        reading(g.reading),
        count(g.cells),
        count(g.models.size),
        link(run, "segmentMap[*]"),
      ]),
    ),
    "### What the prospective record must reach before it can be read",
    table(
      [
        "What must be confirmed",
        "Games needed per decision time",
        "About (evaluation plan §8)",
        "Source",
      ],
      power.needed.map((n) => [n.label, count(n.n), n.about ?? "—", link(power)]),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}
