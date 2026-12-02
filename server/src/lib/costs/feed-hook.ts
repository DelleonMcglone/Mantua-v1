/**
 * Task 016 — the schedule re-fetch, run by the live feed after each
 * discovery (the same schedule as Task 013's spec sync): compare the
 * followed markets' published fee parameters with the version in force,
 * and store a new version with its diff when they differ.
 */

import type { DB } from "../../db/client.ts";
import type { VenueContract } from "../venue-data/model.ts";
import { GAMMA } from "../venue-data/polymarket/rest.ts";
import { detectChange } from "./monitor.ts";
import { saveDetected, versionsOf } from "./store.ts";

/**
 * @param db the Drizzle client
 * @param now the clock
 * @returns the after-discovery hook
 */
export function feeScheduleHook(db: DB, now: () => number) {
  return async (r: { contracts: readonly VenueContract[] }) => {
    const seen = r.contracts.flatMap((c) => (c.publishedFees ? [c.publishedFees] : []));
    const change = detectChange(
      await versionsOf(db, "polymarket"),
      seen,
      now(),
      `${GAMMA}/markets`,
    );
    if (change) await saveDetected(db, "polymarket", change.version, change.diff);
    console.log(
      JSON.stringify({
        task: "016",
        marketsRead: seen.length,
        feeScheduleChange: change ? change.diff : null,
      }),
    );
  };
}
