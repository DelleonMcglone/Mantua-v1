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

/**
 * @param series each contract's stored top-of-book changes, ascending
 * @param horizonMs how long the order rests
 * @returns the filled share and the windows measured
 */
export function makerFillProbability(
  series: readonly (readonly TopRow[])[],
  horizonMs: number = MAKER_HORIZON_MS,
): { probability: number; pairs: number } {
  let filled = 0;
  let pairs = 0;
  for (const rows of series) {
    const first = rows.at(0);
    const last = rows.at(-1);
    if (!first || !last) continue;
    for (let t = first.t; t + horizonMs <= last.t; t += horizonMs) {
      const start = lastAtOrBefore(rows, t);
      if (!start || start.bid === null) continue;
      const bid = start.bid;
      pairs += 1;
      // the rows with t < r.t ≤ t + horizon: did the ask fall to the bid?
      for (let i = firstAfter(rows, t); i < rows.length; i++) {
        const r = rows[i];
        if (r.t > t + horizonMs) break;
        if (r.ask !== null && r.ask <= bid + 1e-9) {
          filled += 1;
          break;
        }
      }
    }
  }
  return { probability: pairs ? filled / pairs : 0, pairs };
}
