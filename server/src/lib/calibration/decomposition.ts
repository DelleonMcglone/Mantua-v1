/**
 * Task 006 — the Murphy decomposition of the Brier score.
 *
 *   BS = REL − RES + UNC                       (forecasts grouped by value)
 *   REL = Σ n_k (f̄_k − ō_k)² / N    calibration error (lower is better)
 *   RES = Σ n_k (ō_k − ō)² / N      discrimination (higher is better)
 *   UNC = ō (1 − ō)                  the base rate's own difficulty
 * The identity is exact when every bin holds one forecast value
 * (`murphyExact`). With wider bins it needs two within-bin terms
 * (Stephenson, Coelho & Jolliffe 2008): BS = REL − RES + UNC + WBV − WBC,
 * WBV = Σ (f_i − f̄_k)² / N, WBC = 2 Σ (o_i − ō_k)(f_i − f̄_k) / N
 * (`murphyBinned`). Both are exact; tests check the identity. Pure.
 */

import type { Binning } from "./reliability.ts";
import type { Pair } from "./scores.ts";

export interface Decomposition {
  reliability: number;
  resolution: number;
  uncertainty: number;
  withinBinVariance: number;
  withinBinCovariance: number;
  bins: number;
}

function decompose(
  groups: readonly (readonly Pair[])[],
  total: number,
  base: number,
): Decomposition {
  let rel = 0;
  let res = 0;
  let wbv = 0;
  let wbc = 0;
  for (const g of groups) {
    if (!g.length) continue;
    const f = g.reduce((s, q) => s + q.p, 0) / g.length;
    const o = g.reduce((s, q) => s + q.y, 0) / g.length;
    rel += g.length * (f - o) ** 2;
    res += g.length * (o - base) ** 2;
    for (const q of g) {
      wbv += (q.p - f) ** 2;
      wbc += 2 * (q.y - o) * (q.p - f);
    }
  }
  return {
    reliability: rel / total,
    resolution: res / total,
    uncertainty: base * (1 - base),
    withinBinVariance: wbv / total,
    withinBinCovariance: wbc / total,
    bins: groups.filter((g) => g.length).length,
  };
}

const baseOf = (pairs: readonly Pair[]) => pairs.reduce((s, q) => s + q.y, 0) / pairs.length;

/** One bin per distinct forecast value: REL − RES + UNC = Brier exactly. */
export function murphyExact(pairs: readonly Pair[]): Decomposition | null {
  if (!pairs.length) return null;
  const groups = new Map<number, Pair[]>();
  for (const q of pairs) groups.set(q.p, [...(groups.get(q.p) ?? []), q]);
  return decompose([...groups.values()], pairs.length, baseOf(pairs));
}

/** Binned decomposition with the two within-bin terms. */
export function murphyBinned(
  pairs: readonly Pair[],
  method: Binning,
  k = 10,
): Decomposition | null {
  if (!pairs.length) return null;
  const groups: Pair[][] = [];
  if (method === "fixed") {
    const g: Pair[][] = Array.from({ length: k }, () => []);
    for (const q of pairs) g[Math.min(k - 1, Math.max(0, Math.floor(q.p * k)))].push(q);
    groups.push(...g);
  } else {
    const sorted = [...pairs].sort((a, b) => a.p - b.p);
    for (let i = 0; i < k; i += 1)
      groups.push(
        sorted.slice(
          Math.floor((i * sorted.length) / k),
          Math.floor(((i + 1) * sorted.length) / k),
        ),
      );
  }
  return decompose(groups, pairs.length, baseOf(pairs));
}
