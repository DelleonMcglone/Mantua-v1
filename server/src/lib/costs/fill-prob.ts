/**
 * Task 016 — a resting buy order's chance of filling: a simple, documented
 * and approximate estimate. An order rests at the best bid at time t; it
 * counts as filled if the best ask falls to that price or below within the
 * horizon (the market traded through it). Measured on a grid over stored
 * top-of-book history. It ignores queue position, so it overstates fills
 * at a crowded price; the output is always flagged approximate. Rows must
 * be ascending by t (binary searches, `venue-data/by-time.ts`). Pure.
 */

import type { TopRow } from "../uncertainty/price.ts";
import { firstAfter, lastAtOrBefore } from "../venue-data/by-time.ts";

export const MAKER_HORIZON_MS = 60 * 60_000;

/** The windows measured so far, and those that filled. */
export interface MakerWindows {
  filled: number;
  pairs: number;
}

/**
 * Adds more contracts' windows; the rows are not kept.
 * @param acc the windows so far
 * @param series each contract's stored top-of-book changes, ascending
 * @param horizonMs how long the order rests
 */
export function addMakerWindows(
  acc: MakerWindows,
  series: readonly (readonly TopRow[])[],
  horizonMs: number = MAKER_HORIZON_MS,
): void {
  for (const rows of series) {
    const first = rows.at(0);
    const last = rows.at(-1);
    if (!first || !last) continue;
    for (let t = first.t; t + horizonMs <= last.t; t += horizonMs) {
      const start = lastAtOrBefore(rows, t);
      if (!start || start.bid === null) continue;
      const bid = start.bid;
      acc.pairs += 1;
      // the rows with t < r.t ≤ t + horizon: did the ask fall to the bid?
      for (let i = firstAfter(rows, t); i < rows.length; i++) {
        const r = rows[i];
        if (r.t > t + horizonMs) break;
        if (r.ask !== null && r.ask <= bid + 1e-9) {
          acc.filled += 1;
          break;
        }
      }
    }
  }
}

/** The filled share of the windows, and how many were measured. */
export const makerFillOf = ({ filled, pairs }: MakerWindows) => ({
  probability: pairs ? filled / pairs : 0,
  pairs,
});

/**
 * @param series each contract's stored top-of-book changes, ascending
 * @param horizonMs how long the order rests
 * @returns the filled share and the windows measured
 */
export function makerFillProbability(
  series: readonly (readonly TopRow[])[],
  horizonMs: number = MAKER_HORIZON_MS,
): { probability: number; pairs: number } {
  const acc: MakerWindows = { filled: 0, pairs: 0 };
  addMakerWindows(acc, series, horizonMs);
  return makerFillOf(acc);
}
