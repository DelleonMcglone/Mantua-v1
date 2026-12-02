/**
 * Task 013 — the work the live feed runs after each discovery: keep every
 * mapped contract's spec current (new versions on change, clarifications
 * re-read at most every 6 hours per market), then record and check any new
 * settlements. Production wiring of `syncSpecs` and `syncSettlements`.
 */

import type { DB } from "../../db/client.ts";
import type { HttpDeps } from "../venue-data/http.ts";
import type { MappingResult } from "../venue-data/mapping.ts";
import type { VenueContract } from "../venue-data/model.ts";
import { clarificationsReader } from "../venue-data/polymarket/clarifications.ts";
import { fetchResolved } from "../venue-data/polymarket/resolved.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "./confirmations.ts";
import { syncSettlements } from "./settlement-sync.ts";
import { gameResult, pendingSettlements, saveSettlement } from "./settlement-store.ts";
import { syncSpecs } from "./spec-sync.ts";
import { getSpec, latestSpecVersions, saveSpecVersion } from "./store.ts";

/**
 * @param db the Drizzle client
 * @param http the venue REST transport
 * @param now the clock
 * @returns the after-discovery hook and a summary log line writer
 */
export function contractSpecHook(db: DB, http: HttpDeps, now: () => number) {
  const clarifications = clarificationsReader(http, now);
  return async (r: { contracts: readonly VenueContract[]; results: readonly MappingResult[] }) => {
    const specs = await syncSpecs(
      {
        now,
        confirmations: OWNER_SPEC_CONFIRMATIONS,
        clarifications,
        latest: (ids) => latestSpecVersions(db, "polymarket", ids),
        save: (row) => saveSpecVersion(db, "polymarket", row),
      },
      r.contracts,
      r.results,
    );
    const settled = await syncSettlements({
      pending: () => pendingSettlements(db, "polymarket", now()),
      resolved: (ids) => fetchResolved(http, ids),
      result: (gameId) => gameResult(db, gameId),
      spec: (id, at) => getSpec(db, id, at),
      save: (row) => saveSettlement(db, "polymarket", row, now()),
    });
    console.log(JSON.stringify({ task: "013", specs, settlements: settled }));
  };
}
