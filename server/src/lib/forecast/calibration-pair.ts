/**
 * Task 119 — Mantua's Brier score against the reference price's, on the
 * same games, and whether the difference can be told from chance.
 *
 * The difference is taken game by game and given a seeded bootstrap 95%
 * interval. The label names a direction only with at least `minToCompare`
 * games and an interval that excludes zero; otherwise it says "too few to
 * judge" or "within the noise" (season/noise.ts, as the season track
 * record does). Pure.
 */
import { bootstrapMeanCi } from "../calibration/bootstrap.ts";
import { lossBrier } from "../calibration/scores.ts";
import { labelFor } from "../season/noise.ts";
import type { Interval, NoiseLabel } from "../season/types.ts";
import { referenceBpsOf, type ScoredRecord } from "./scoring.ts";

export interface PairScores {
  n: number;
  mantuaBrier: number;
  referenceBrier: number;
  /** Mantua's Brier minus the reference's, per game, with its 95% interval. */
  difference: Interval | null;
  label: NoiseLabel;
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000;
const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

/**
 * @param matched settled games that each have a reference price
 * @param minToCompare fewest games before a direction may be named
 * @returns both scores on those games, or null with none
 */
export function pairScores(
  matched: readonly ScoredRecord[],
  minToCompare: number,
): PairScores | null {
  if (matched.length === 0) return null;
  const y = (r: ScoredRecord): 0 | 1 => (r.outcome === 1 ? 1 : 0);
  const a = matched.map((r) => lossBrier(r.agentBps / 10_000, y(r)));
  const b = matched.map((r) => lossBrier((referenceBpsOf(r) ?? 0) / 10_000, y(r)));
  const ci = bootstrapMeanCi(a.map((x, n) => x - b[n]));
  const difference = ci ? { value: round3(ci.mean), lo: round3(ci.lo), hi: round3(ci.hi) } : null;
  return {
    n: matched.length,
    mantuaBrier: round3(mean(a)),
    referenceBrier: round3(mean(b)),
    difference,
    label: labelFor(difference, 0, matched.length, minToCompare, {
      above: "agent worse",
      below: "agent better",
    }),
  };
}
