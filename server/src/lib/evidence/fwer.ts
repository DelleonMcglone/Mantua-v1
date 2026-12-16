/**
 * Track B3 — family-wise error control for confirmatory families.
 *
 * Benjamini–Hochberg (fdr.ts) bounds the share of false discoveries and
 * suits exploratory screens. A confirmatory question ("does this candidate
 * beat the market?") wants the chance of even one false claim bounded:
 * Holm (1979) does that, is never less powerful than Bonferroni, and holds
 * under any dependence between the tests.
 *
 * For m p-values sorted ascending, Holm's adjusted value of the i-th
 * (1-based) is max over j ≤ i of min(1, (m − j + 1) · p_(j)). A test is
 * rejected at level α when its adjusted value is at most α. Returned in the
 * input order. Pure.
 *
 * Which correction a family gets is declared before the run, in its
 * experiment registry entry (`docs/experiments/registry.json`, field
 * `family.correction`), never chosen after seeing the results.
 */

import { benjaminiHochberg } from "./fdr.ts";

const round = (x: number) => Math.round(x * 1e12) / 1e12;

/** @returns Holm-adjusted p-values, in the order given */
export function holm(ps: readonly number[]): number[] {
  const m = ps.length;
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m).fill(1);
  let running = 0;
  order.forEach(([p, i], k) => {
    running = Math.max(running, Math.min(1, (m - k) * p));
    out[i] = round(running);
  });
  return out;
}

/** @returns Bonferroni-adjusted p-values, in the order given */
export function bonferroni(ps: readonly number[]): number[] {
  return ps.map((p) => round(Math.min(1, p * ps.length)));
}

export type Correction = "holm" | "bonferroni" | "bh";

/** The registered correction for a family, applied. */
export function adjust(ps: readonly number[], correction: Correction): number[] {
  if (correction === "bh") return benjaminiHochberg(ps);
  return correction === "holm" ? holm(ps) : bonferroni(ps);
}
