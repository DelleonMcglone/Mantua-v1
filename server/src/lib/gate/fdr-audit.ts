/**
 * Task 011 — the FDR audit of a Task 007 evidence run. The verdict family
 * (every line's encompassing, combination-gain and paired raw p-values)
 * and the segment family (every tested cell's gain and paired p-values)
 * are recomputed with an independent Benjamini–Hochberg and compared with
 * the stored q-values; every verdict and segment reading is re-derived from
 * the pre-registered rules (docs/evaluation-plan-007.md §6–7). Pure.
 */

import { benjaminiHochberg } from "./bh-check.ts";

const ALPHA = 0.05;

interface Line {
  model: string;
  mode: string;
  coverage: { withMarket: number };
  gain: { logLoss: { mean: number } } | null;
  paired: { logLoss: { mean: number } } | null;
  adjusted: {
    raw: Record<"encompassing" | "gain" | "paired", number>;
    q: Record<"encompassing" | "gain" | "paired", number>;
    verdict: string;
  };
}

interface Cell {
  model: string;
  mode: string;
  segment: string;
  value: string;
  gain: { mean: number; p: number; q: number } | null;
  paired: { mean: number; p: number; q: number } | null;
  reading: string;
}

export interface EvidenceRun {
  minN: number;
  lines: Line[];
  segmentMap: Cell[];
}

const KEYS = ["encompassing", "gain", "paired"] as const;

function family(raw: number[], stored: number[]) {
  const q = benjaminiHochberg(raw);
  return {
    size: raw.length,
    maxDiff: q.reduce((m, x, i) => Math.max(m, Math.abs(x - stored[i])), 0),
    q,
  };
}

export function fdrAudit(run: EvidenceRun) {
  const v = family(
    run.lines.flatMap((l) => KEYS.map((k) => l.adjusted.raw[k])),
    run.lines.flatMap((l) => KEYS.map((k) => l.adjusted.q[k])),
  );
  const verdictMismatches = run.lines.flatMap((l, i) => {
    const q = { encompassing: v.q[i * 3], gain: v.q[i * 3 + 1], paired: v.q[i * 3 + 2] };
    const expected =
      l.coverage.withMarket < run.minN
        ? "insufficient data"
        : q.encompassing <= ALPHA && q.gain <= ALPHA && (l.gain?.logLoss.mean ?? 0) < 0
          ? "adds information beyond market"
          : q.paired <= ALPHA && (l.paired?.logLoss.mean ?? 0) > 0
            ? "market is more reliable"
            : "no measurable information";
    return expected === l.adjusted.verdict
      ? []
      : [`${l.model} ${l.mode}: stored "${l.adjusted.verdict}", rules give "${expected}"`];
  });
  const refs = run.segmentMap.flatMap((c) =>
    [c.gain, c.paired].filter((x): x is NonNullable<typeof x> => x !== null),
  );
  const s = family(
    refs.map((r) => r.p),
    refs.map((r) => r.q),
  );
  let k = 0;
  const qOf = new Map<object, number>();
  for (const r of refs) qOf.set(r, s.q[k++]);
  const segmentMismatches = run.segmentMap.flatMap((c) => {
    if (c.reading === "too few games") return [];
    const gq = c.gain ? (qOf.get(c.gain) ?? 1) : 1;
    const pq = c.paired ? (qOf.get(c.paired) ?? 1) : 1;
    const expected =
      c.gain && gq <= ALPHA && c.gain.mean < 0
        ? "model adds"
        : c.paired && pq <= ALPHA && c.paired.mean > 0
          ? "market more reliable"
          : "—";
    return expected === c.reading
      ? []
      : [
          `${c.model} ${c.mode} ${c.segment}=${c.value}: stored "${c.reading}", rules give "${expected}"`,
        ];
  });
  return {
    verdictFamily: { size: v.size, maxDiff: v.maxDiff },
    verdictMismatches,
    segmentFamily: { size: s.size, maxDiff: s.maxDiff },
    segmentMismatches,
    pass:
      v.maxDiff < 1e-9 &&
      s.maxDiff < 1e-9 &&
      verdictMismatches.length === 0 &&
      segmentMismatches.length === 0,
  };
}
