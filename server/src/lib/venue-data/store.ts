/**
 * Task 012 (D-164) — the Postgres `FeedSink`: the feed's writes into the
 * venue-data tables (migration 0042). Operator-only data: nothing public
 * reads these tables (D-139 condition 2).
 */

import type { DB } from "../../db/client.ts";
import type { MappingResult } from "./mapping.ts";
import type { BookSnapshot, LastTrade, TopOfBook, VenueContract, VenueId } from "./model.ts";
import type { FeedSink, Heartbeat, Incident, StatusRow } from "./sink.ts";
import { saveBook, saveHeartbeat, saveIncident, saveTop, saveTrade } from "./store-books.ts";
import { saveContracts, saveStats, saveStatuses } from "./store-contracts.ts";
import { saveMappings, scheduleGames } from "./store-mappings.ts";

/**
 * Bind the sink to a database.
 * @param db the Drizzle client
 * @returns the sink
 */
export function pgSink(db: DB): FeedSink {
  return {
    contracts: (v: VenueId, cs: readonly VenueContract[], at: number) =>
      saveContracts(db, v, cs, at),
    stats: (v: VenueId, cs: readonly VenueContract[], at: number) => saveStats(db, v, cs, at),
    statuses: (v: VenueId, rows: readonly StatusRow[]) => saveStatuses(db, v, rows),
    mappings: (v: VenueId, rs: readonly MappingResult[]) => saveMappings(db, v, rs),
    book: (s: BookSnapshot, source: "rest" | "stream") => saveBook(db, s, source),
    top: (v: VenueId, id: string, t: TopOfBook, venueTs: number, at: number) =>
      saveTop(db, v, id, t, venueTs, at),
    trade: (v: VenueId, id: string, t: LastTrade, at: number) => saveTrade(db, v, id, t, at),
    heartbeat: (v: VenueId, h: Heartbeat) => saveHeartbeat(db, v, h),
    incident: (v: VenueId, i: Incident) => saveIncident(db, v, i),
    games: (w: { from: number; to: number }) => scheduleGames(db, w),
  };
}
