/**
 * Task 001 (D-152) — the `IngestSink` backed by the database: one
 * snapshot's mappings, raw, no-vig and consensus rows, then its fetch
 * ledger line, in that order so a crash between steps leaves the fetch
 * unrecorded and the resume re-does it (every write is idempotent).
 */

import type { DB } from "../../db/client.ts";
import type { IngestSink } from "./ingest.ts";
import { insertDerivedRows, recordFetch, upsertGameMappings, wasFetched } from "./store.ts";

/**
 * @param db the Drizzle database
 * @param provider the provider name recorded on every row
 * @param mode `historical` for the backfill, `live` for the incremental command
 */
export function dbSink(db: DB, provider: string, mode: "historical" | "live"): IngestSink {
  return {
    alreadyFetched: (requestedAtMs) => wasFetched(db, provider, mode, new Date(requestedAtMs)),
    write: async (snapshot, matches, derived) => {
      await upsertGameMappings(db, provider, snapshot.events, matches);
      await insertDerivedRows(db, derived);
      await recordFetch(db, {
        provider,
        mode,
        requestedAt: new Date(snapshot.requestedAt),
        snapshotAt: new Date(snapshot.snapshotAt),
        events: snapshot.events.length,
        rawRows: derived.raw.length,
        rejected: snapshot.rejected,
        creditsRemaining: snapshot.creditsRemaining,
      });
    },
  };
}
