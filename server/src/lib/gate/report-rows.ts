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

/**
 * Review finding 2 — the earlier line whose vault results are identical
 * (paired log loss and encompassing coefficient within 1e−12), if any.
 */
export function twinOf(run: VaultRun, i: number): string {
  const l = run.lines[i];
  const same = (a?: number, b?: number) =>
    a !== undefined && b !== undefined && Math.abs(a - b) <= 1e-12;
  const j = run.lines.findIndex(
    (o, k) =>
      k < i &&
      same(o.paired?.logLoss.mean, l.paired?.logLoss.mean) &&
      same(o.encompassing?.modelCoef, l.encompassing?.modelCoef),
  );
  return j < 0 ? "—" : `${run.lines[j].model} (${run.lines[j].mode})`;
}

export const distinctResults = (run: VaultRun) =>
  run.lines.filter((_, i) => twinOf(run, i) === "—").length;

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
      m(num(l.adjusted.q.paired)),
      m(l.encompassing ? est(l.encompassing.modelCoef, ...l.encompassing.ci, 3) : "—"),
      m(g ? est(g.mean, ...g.ci) + (unrepro.includes(l.model) ? NOT_REPRODUCED : "") : "—"),
      x ? `${l.adjusted.verdict} (excluded, direction only: ${x.reason})` : l.adjusted.verdict,
      twinOf(run, i),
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
  "Same vault results as",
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
        m(num(c.paired?.q)),
        m(num(c.gain?.mean) + (unrepro.includes(c.model) ? NOT_REPRODUCED : "")),
        m(num(c.gain?.q)),
        link(run, `segmentMap[${String(i)}]`),
      ],
    ];
  });
}

export const idx = (run: VaultRun, verdict: string) =>
  run.lines.flatMap((l, i) => (l.adjusted.verdict === verdict ? [i] : []));
