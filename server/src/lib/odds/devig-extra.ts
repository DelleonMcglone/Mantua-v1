/**
 * Track C3 — two more ways to take the vig out, for research only:
 *
 *   shin   — Shin (1993): the margin is what the book charges for the
 *            share z of money it believes is informed. Solves z so the
 *            sides sum to one: p_i = (√(z² + 4(1 − z)·π_i²/S) − z) / (2(1 − z)).
 *            It takes more from long shots than from favourites. With two
 *            sides it gives the same answer as `additive`.
 *   power  — p_i = π_i^k with k chosen so the sides sum to one; also
 *            takes more from long shots.
 *
 * The production consensus keeps its method (`convert.ts`, D-129/D-152);
 * nothing here is imported by it. `deVigEvery` returns all four methods
 * side by side, each labelled, so a study can record which method made
 * which number. Pure.
 */

import { deVig, DE_VIG_METHODS } from "./convert.ts";

export const RESEARCH_DE_VIG_METHODS = [...DE_VIG_METHODS, "shin", "power"] as const;
export type ResearchDeVigMethod = (typeof RESEARCH_DE_VIG_METHODS)[number];

const isProb = (p: number): boolean => Number.isFinite(p) && p > 0 && p < 1;
const total = (xs: readonly number[]) => xs.reduce((s, p) => s + p, 0);

function bisect(f: (x: number) => number, lo: number, hi: number): number {
  let [a, b] = [lo, hi];
  for (let i = 0; i < 200 && b - a > 1e-15; i += 1) {
    const m = (a + b) / 2;
    if (f(a) * f(m) <= 0) b = m;
    else a = m;
  }
  return (a + b) / 2;
}

const shinSides = (implied: readonly number[], z: number, s: number) =>
  implied.map((p) => (Math.sqrt(z * z + (4 * (1 - z) * p * p) / s) - z) / (2 * (1 - z)));

/**
 * @returns the no-vig sides and Shin's z (the informed share), or null when a side is
 *   invalid or the book has no margin to remove (sum ≤ 1)
 */
export function shinDeVig(implied: readonly number[]): { sides: number[]; z: number } | null {
  if (implied.length < 2 || !implied.every(isProb)) return null;
  const s = total(implied);
  if (s <= 1) return s === 1 ? { sides: [...implied], z: 0 } : null;
  const z = bisect((x) => total(shinSides(implied, x, s)) - 1, 0, 0.999999);
  const sides = shinSides(implied, z, s);
  return sides.every(isProb) ? { sides, z } : null;
}

/** @returns the no-vig sides and the exponent k, or null as `shinDeVig` */
export function powerDeVig(implied: readonly number[]): { sides: number[]; k: number } | null {
  if (implied.length < 2 || !implied.every(isProb)) return null;
  const s = total(implied);
  if (s <= 1) return s === 1 ? { sides: [...implied], k: 1 } : null;
  const k = bisect((x) => total(implied.map((p) => p ** x)) - 1, 1, 50);
  const sides = implied.map((p) => p ** k);
  return sides.every(isProb) ? { sides, k } : null;
}

export interface DeVigObservation {
  method: ResearchDeVigMethod;
  /** null when the method cannot be applied to these prices. */
  sides: number[] | null;
}

/** Every method on the same implied sides, each labelled with its method. */
export function deVigEvery(implied: readonly number[]): DeVigObservation[] {
  return RESEARCH_DE_VIG_METHODS.map((method) => ({
    method,
    sides:
      method === "shin"
        ? (shinDeVig(implied)?.sides ?? null)
        : method === "power"
          ? (powerDeVig(implied)?.sides ?? null)
          : deVig(implied, method),
  }));
}
