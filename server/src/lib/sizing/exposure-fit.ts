/**
 * Task 024 — sizing's use of the pre-trade exposure check. Sizing (Task
 * 018) is handed a function that says whether a size passes the check
 * (no Task 018 limit breached, the correlated risk budget kept). When the
 * size it reached does not pass, it is scaled down to the largest size
 * that does, and the binding limit is reported as correlated exposure.
 * Sizing itself stays free of exposure code: it only calls the function.
 */

import type { PortfolioState } from "./portfolio.ts";
import type { Opportunity } from "./types.ts";

/** Whether a size, in contracts, passes the pre-trade exposure check. */
export type ExposureFit = (contracts: number) => boolean;
/** The check for one opportunity against one portfolio state (slate sizing adds positions as it goes). */
export type FitFor = (o: Opportunity, pf: PortfolioState) => ExposureFit;
export const EXPOSURE_BINDING = "limited by correlated exposure";

/**
 * @param size the size reached by Kelly and the caps, which does not pass
 * @param minOrder the smallest order
 * @param fit the check
 * @returns the largest size from the minimum order up that passes, or 0 when none does
 */
export function scaleToFit(size: number, minOrder: number, fit: ExposureFit): number {
  if (size < minOrder || !fit(minOrder)) return 0;
  let [lo, hi] = [minOrder, size];
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fit(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}
