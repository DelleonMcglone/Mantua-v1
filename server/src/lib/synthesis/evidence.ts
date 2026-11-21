/**
 * Task 008 — the per-game readings on top of the interval (which Task 015's
 * uncertainty module computes): the eligible models' disagreement and the
 * "evidence to disagree with the market" flag. The flag is true only
 * when at least one model is eligible and the 95% interval of the
 * synthesized probability excludes the market's probability; a gap whose
 * interval includes the market is noise, not an edge. Pure.
 */

import type { Disagreement } from "./types.ts";

/**
 * @param interval the synthesized probability's interval
 * @param market the market probability
 * @param eligible how many models are eligible
 */
export function evidenceFlag(
  interval: readonly [number, number] | null,
  market: number,
  eligible: number,
): boolean {
  if (eligible === 0 || interval === null) return false;
  return interval[0] > market || interval[1] < market;
}

/** @returns spread of the eligible models' probabilities; null with fewer than two */
export function disagreement(ps: readonly number[]): Disagreement | null {
  if (ps.length < 2) return null;
  const mean = ps.reduce((s, p) => s + p, 0) / ps.length;
  const sd = Math.sqrt(ps.reduce((s, p) => s + (p - mean) ** 2, 0) / (ps.length - 1));
  return { n: ps.length, sd, range: Math.max(...ps) - Math.min(...ps) };
}
