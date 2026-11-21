/**
 * Task 011 — the disagreement-patterns section of the Stage 1 report: the
 * Task 009 track record, every cell, with a tally by judgement. At a
 * decision time that pools an excluded input the magnitudes are withheld
 * and the judgement is kept as direction only. Pure.
 */

import type { Exclusion } from "./exclusions.ts";
import { count, est, link, table, WITHHELD } from "./report-format.ts";
import type { ExplainCell, Source } from "./report-types.ts";

const pools = (decision: string, excl: readonly Exclusion[]) =>
  excl.some((e) => e.mode === decision);

export function disagreementSection(
  cells: readonly ExplainCell[],
  src: Source,
  excl: readonly Exclusion[],
): string {
  const rows = cells.map((c, i) => {
    const w = (s: string) => (pools(c.decision, excl) ? WITHHELD : s);
    return [
      c.decision,
      c.category,
      c.dominant,
      count(c.n),
      w(c.lossDiff ? est(c.lossDiff.mean, c.lossDiff.lo, c.lossDiff.hi) : "—"),
      w(c.clv ? `${est(c.clv.mean, c.clv.lo, c.clv.hi)} (${count(c.clvN)})` : "—"),
      c.judgement,
      link(src, `cells[${String(i)}]`),
    ];
  });
  const by = new Map<string, number>();
  for (const c of cells) by.set(c.judgement, (by.get(c.judgement) ?? 0) + 1);
  const tally = [...by].map(([j, n]) => `${j} ${String(n)}`).join(", ");
  return [
    "## Disagreement patterns",
    `Task 009 track record, ${String(cells.length)} cells (${link(src, "cells")}): ${tally}. Each interval is a 95% bootstrap interval over (model × game) pairs, with no correction across cells; about 13 models share each game, so the intervals are too narrow. The classification rules were revised twice after the first hand check (12 of 20 right under the rules as first registered, 18 of 20 on a fresh sample after the revisions, checked by the implementing agent: [hand check](benchmarks/explain-009-2026-11-20/hand-check.md)), so the categories are exploratory. At a decision time that pools an excluded input the magnitudes are withheld; the judgement is kept as direction only.`,
    table(
      [
        "Decision",
        "Category",
        "Dominant factor",
        "Pairs (model × game)",
        "Model − market log loss [95%]",
        "CLV [95%] (pairs)",
        "Judgement",
        "Source",
      ],
      rows,
    ),
  ].join("\n\n");
}
