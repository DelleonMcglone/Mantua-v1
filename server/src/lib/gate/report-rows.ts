/**
 * Task 011 — the rows the Stage 1 report's evidence tables share: one
 * vault verdict line, one segment cell, and the lines with a verdict. A
 * result excluded for look-ahead keeps its count and verdict direction;
 * its magnitudes are withheld. Pure.
 */

import { excludedBy, type Exclusion } from "./exclusions.ts";
import { count, est, link, num, WITHHELD } from "./report-format.ts";
import type { VaultRun } from "./report-types.ts";

export const ADDS = "adds information beyond market";
export const MARKET = "market is more reliable";

const NOT_REPRODUCED = " (not reproduced)";

export const lineRow =
  (run: VaultRun, excl: readonly Exclusion[], unrepro: readonly string[] = []) =>
  (i: number) => {
    const l = run.lines[i];
    const x = excludedBy(excl, l.model, l.mode);
    const p = l.paired?.logLoss;
    const g = l.gain?.logLoss;
    const m = (s: string) => (x ? WITHHELD : s);
    return [
      l.model,
      l.kind,
      l.mode,
      count(l.paired?.n ?? 0),
      m(p ? est(p.mean, ...p.ci) : "—"),
      m(num(l.adjusted.q.paired, 3)),
      m(l.encompassing ? est(l.encompassing.modelCoef, ...l.encompassing.ci, 3) : "—"),
      m(g ? est(g.mean, ...g.ci) + (unrepro.includes(l.model) ? NOT_REPRODUCED : "") : "—"),
      x ? `${l.adjusted.verdict} (excluded, direction only: ${x.reason})` : l.adjusted.verdict,
      link(run, `lines[${String(i)}]`),
    ];
  };

export const LINE_HEAD = [
  "Model",
  "Kind",
  "Decision",
  "Games (paired, with a closing line)",
  "Model − market log loss [95%]",
  "q (paired)",
  "Coefficient beyond market [95%]",
  "Combination gain [95%] (negative = model helps)",
  "Verdict",
  "Source",
];

export const CELL_HEAD = [
  "Model",
  "Decision",
  "Segment",
  "Value",
  "Games",
  "Model − market log loss",
  "q (paired)",
  "Combination gain",
  "q (gain)",
  "Source",
];

export function cellRows(
  run: VaultRun,
  reading: string,
  excl: readonly Exclusion[],
  unrepro: readonly string[] = [],
) {
  return run.segmentMap.flatMap((c, i) => {
    if (c.reading !== reading) return [];
    const m = (s: string) => (excludedBy(excl, c.model, c.mode) ? WITHHELD : s);
    return [
      [
        c.model,
        c.mode,
        c.segment,
        c.value,
        count(c.n),
        m(num(c.paired?.mean)),
        m(num(c.paired?.q, 3)),
        m(num(c.gain?.mean) + (unrepro.includes(c.model) ? NOT_REPRODUCED : "")),
        m(num(c.gain?.q, 3)),
        link(run, `segmentMap[${String(i)}]`),
      ],
    ];
  });
}

export const idx = (run: VaultRun, verdict: string) =>
  run.lines.flatMap((l, i) => (l.adjusted.verdict === verdict ? [i] : []));
