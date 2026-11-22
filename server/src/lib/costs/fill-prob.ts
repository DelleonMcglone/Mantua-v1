/**
 * Task 016 — a resting buy order's chance of filling: a simple, documented
 * and approximate estimate. An order rests at the best bid at time t; it
 * counts as filled if the best ask falls to that price or below within the
 * horizon (the market traded through it). Measured on a grid over stored
 * top-of-book history. It ignores queue position, so it overstates fills
 * at a crowded price; the output is always flagged approximate. Pure.
 */

import type { TopRow } from "../uncertainty/price.ts";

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
      const start = rows.filter((r) => r.t <= t).at(-1);
      if (!start || start.bid === null) continue;
      const bid = start.bid;
      pairs += 1;
      if (
        rows.some((r) => r.t > t && r.t <= t + horizonMs && r.ask !== null && r.ask <= bid + 1e-9)
      )
        filled += 1;
    }
  }
  return { probability: pairs ? filled / pairs : 0, pairs };
}
