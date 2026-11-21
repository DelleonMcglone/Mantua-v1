/**
 * Task 011 — the evidence sections of the Stage 1 report: where forecasts
 * beat the market, where the market is more reliable (every line and
 * every such segment cell, as detailed as the first), and where we can't
 * tell yet. A look-ahead-excluded result shows its direction only. Pure.
 */

import { count, est, link, table } from "./report-format.ts";
import { ADDS, cellRows, CELL_HEAD, idx, LINE_HEAD, lineRow, MARKET } from "./report-rows.ts";
import type { Exclusion } from "./exclusions.ts";
import { devAgainst, devLeads, type DevModels } from "./report-dev.ts";
import type { ExplainCell, Source, VaultRun } from "./report-types.ts";

export function beatsSection(
  run: VaultRun,
  cells: readonly ExplainCell[],
  explain: Source,
  dev?: { run: DevModels; excl: readonly Exclusion[] },
): string {
  const adds = idx(run, ADDS);
  const cellsAdd = cellRows(run, "model adds", []);
  const won = cells.flatMap((c, i) => (c.judgement === "model beat the market" ? [{ c, i }] : []));
  return [
    "## Where forecasts beat the market",
    `- **Vault lines** with the verdict "${ADDS}": ${String(adds.length)} of ${String(run.lines.length)} lines (${link(run, "lines[*].adjusted.verdict")}).`,
    `- **Vault segment cells** reading "model adds": ${String(cellsAdd.length)} of ${String(run.segmentMap.length)} segment cells (${link(run, "segmentMap[*].reading")}).`,
    `- **Disagreement track record** cells judged "model beat the market": ${String(won.length)} of ${String(cells.length)} cells (${link(explain, "cells[*].judgement")}).`,
    dev ? devLeads(dev.run, dev.excl) : "",
    table(LINE_HEAD, adds.map(lineRow(run, []))),
    table(CELL_HEAD, cellsAdd),
    table(
      [
        "Decision",
        "Category",
        "Dominant factor",
        "Pairs (model × game)",
        "Model − market log loss [95%]",
        "CLV [95%] (pairs)",
        "Source",
      ],
      won.map(({ c, i }) => [
        c.decision,
        c.category,
        c.dominant,
        count(c.n),
        c.lossDiff ? est(c.lossDiff.mean, c.lossDiff.lo, c.lossDiff.hi) : "—",
        c.clv ? `${est(c.clv.mean, c.clv.lo, c.clv.hi)} (${count(c.clvN)})` : "—",
        link(explain, `cells[${String(i)}]`),
      ]),
    ),
    won.length
      ? wonCaveat(
          won.map((w) => w.c),
          cells.length,
          explain,
        )
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** How much a winning disagreement cell can bear: no correction, and where the market moved. */
function wonCaveat(won: readonly ExplainCell[], cells: number, explain: Source): string {
  const away = won.every((c) => c.clv !== null && c.clv.hi < 0);
  return [
    `**How much this can bear.** Each cell is a 95% bootstrap interval with no correction across the ${String(cells)} cells, so about ${(cells * 0.025).toFixed(1)} would favour the model by chance alone (${link(explain, "cells")}).`,
    away
      ? "In these games the line moved away from the model between the decision time and the close (closing line value below zero), which is not what a model with information the market lacked would show."
      : "",
    "The rows are (model × game) pairs, with about 13 correlated models per game, and the bootstrap resamples pairs, not games: the intervals are too narrow and the chance count is an understatement.",
    "No claim of this report rests on these cells, and no signal is made eligible by them.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function marketSection(
  run: VaultRun,
  excl: readonly Exclusion[],
  unrepro: readonly string[] = [],
  dev?: DevModels,
): string {
  const rows = idx(run, MARKET);
  const tight = rows.filter((i) => run.lines[i].adjusted.q.paired >= 0.04).length;
  const cells = cellRows(run, "market more reliable", excl, unrepro);
  return [
    "## Where the market is more reliable",
    `${String(rows.length)} of ${String(run.lines.length)} vault lines have the verdict "${MARKET}" (${link(run, "lines[*].adjusted.verdict")}). A positive log-loss difference means the model was worse than the market; q is the Benjamini–Hochberg adjusted p-value over the 84-test verdict family. "(not reproduced)" marks a combination-gain number the logged vault reproduction did not match (see the integrity audit); every verdict rests on the paired test, which it matched. ${String(tight)} of these verdicts have a paired q of 0.04 or more, against the 0.05 threshold: they hold, with little room. "Same vault results as" names an earlier line with identical results: the vault has no injury reports or snap counts and no report-time QB data (evaluation plan §3), so those specialists are silent there and repeat another model.`,
    table(LINE_HEAD, rows.map(lineRow(run, excl, unrepro))),
    `### Segment cells where the market is more reliable\n\n${String(cells.length)} of ${String(run.segmentMap.length)} segment cells (${link(run, "segmentMap[*].reading")}); q is over the segment family.`,
    table(CELL_HEAD, cells),
    dev ? devAgainst(dev, excl) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
