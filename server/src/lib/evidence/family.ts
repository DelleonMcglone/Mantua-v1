/**
 * Task 007 — multiple-comparison control for the verdicts. Every
 * candidate × decision time contributes three p-values (encompassing,
 * combination gain, paired loss); all of them form one Benjamini–Hochberg
 * family. Each line gets its raw and adjusted values and its verdict from
 * the pre-registered rules. Pure.
 */

import type { EvalLine } from "./evaluate.ts";
import { benjaminiHochberg } from "./fdr.ts";
import { evidenceVerdict, type EvidenceVerdict } from "./verdict.ts";

export interface Adjusted {
  raw: { encompassing: number; gain: number; paired: number };
  q: { encompassing: number; gain: number; paired: number };
  verdict: EvidenceVerdict;
}

/**
 * @param minN fewest regular-season games with a market for a verdict
 * @returns one entry per line, in the same order
 */
export function adjustFamily(lines: readonly EvalLine[], minN: number, alpha = 0.05): Adjusted[] {
  const raw = lines.map((l) => ({
    encompassing: l.encompassing?.p ?? 1,
    gain: l.gain?.logLoss.p ?? 1,
    paired: l.paired?.logLoss.p ?? 1,
  }));
  const flat = raw.flatMap((r) => [r.encompassing, r.gain, r.paired]);
  const q = benjaminiHochberg(flat);
  return lines.map((l, i) => {
    const qi = { encompassing: q[3 * i], gain: q[3 * i + 1], paired: q[3 * i + 2] };
    return {
      raw: raw[i],
      q: qi,
      verdict: evidenceVerdict({
        n: l.encompassing?.n ?? 0,
        minN,
        encompassingQ: (l.encompassing?.modelCoef ?? 0) > 0 ? qi.encompassing : 1,
        gainQ: qi.gain,
        gainMean: l.gain?.logLoss.mean ?? 0,
        pairedQ: qi.paired,
        pairedMean: l.paired?.logLoss.mean ?? 0,
        alpha,
      }),
    };
  });
}
