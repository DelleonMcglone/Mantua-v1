/**
 * Task 016 — the cost model Task 014's `expected_value` takes as `costs`:
 * a taker order held to settlement, priced by `estimateCosts` with the
 * venue's fee schedule versions (the one in force at as_of is used).
 */

import type { CostModel } from "../ev/costs.ts";
import { estimateCosts } from "./estimate.ts";
import type { FeeVersion } from "./schedule.ts";

export const COST_MODEL_ID = "costs-016/1";

/**
 * @param versionsOf every known fee schedule version of a venue
 * @returns the cost model
 */
export function costModel(versionsOf: (venue: string) => readonly FeeVersion[]): CostModel {
  return {
    id: COST_MODEL_ID,
    estimate: (i) =>
      estimateCosts({
        ...i,
        orderType: "taker",
        path: "hold_to_settlement",
        versions: versionsOf(i.venue),
      }),
  };
}
