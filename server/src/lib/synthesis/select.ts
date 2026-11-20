/**
 * Task 008 — the pre-registered method choice. On the selection folds'
 * per-game log losses (same games for every method), the method with the
 * lowest mean wins; a simpler method (order: market only, equal weights,
 * shrunk stacking, unregularized stacking) is chosen instead when its
 * paired difference to the winner has a 95% bootstrap interval reaching 0.
 * Methods outside that order (the recalibrated-market reference) are
 * never chosen. Pure and seeded.
 */

import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import { SIMPLICITY } from "./methods.ts";
import type { MethodName } from "./types.ts";

export interface MethodLine {
  method: MethodName;
  mean: number;
  /** Paired (method − winner) per-game loss difference, or null for the winner. */
  vsWinner: MeanCi | null;
}

/**
 * @param losses method → per-game log loss, aligned game by game
 * @returns the chosen method, the raw winner and the table
 */
export function chooseMethod(
  losses: Partial<Record<MethodName, readonly number[]>>,
  opts: { seed: number; resamples: number },
): { chosen: MethodName; winner: MethodName; table: MethodLine[] } {
  const candidates = SIMPLICITY.filter((m) => losses[m]?.length);
  if (!candidates.length) throw new Error("chooseMethod: no losses");
  const mean = (m: MethodName) => {
    const xs = losses[m] as readonly number[];
    return xs.reduce((s, x) => s + x, 0) / xs.length;
  };
  const winner = candidates.reduce((a, b) => (mean(b) < mean(a) ? b : a));
  const w = losses[winner] as readonly number[];
  const table: MethodLine[] = candidates.map((method) => ({
    method,
    mean: mean(method),
    vsWinner:
      method === winner
        ? null
        : bootstrapMeanCi(
            (losses[method] as readonly number[]).map((x, i) => x - w[i]),
            opts,
          ),
  }));
  const chosen =
    table.find((l) => l.method === winner || (l.vsWinner !== null && l.vsWinner.lo <= 0))?.method ??
    winner;
  return { chosen, winner, table };
}
