/**
 * Task 012 — an in-memory `FeedSink` for tests: records every write in
 * order so a test can assert exactly what the feed stored. Test-only.
 */

import type { MatchGame } from "../odds/game-match.ts";
import type { MappingResult } from "./mapping.ts";
import type { BookSnapshot, LastTrade, TopOfBook, VenueContract } from "./model.ts";
import type { FeedSink, Heartbeat, Incident, StatusRow } from "./sink.ts";

export class MemorySink implements FeedSink {
  contractRows: VenueContract[] = [];
  statusRows: StatusRow[] = [];
  mappingRows: MappingResult[] = [];
  books: { s: BookSnapshot; source: "rest" | "stream" }[] = [];
  tops: { contractId: string; top: TopOfBook; venueTs: number; receivedAt: number }[] = [];
  trades: { contractId: string; trade: LastTrade; receivedAt: number }[] = [];
  heartbeats: Heartbeat[] = [];
  incidents: Incident[] = [];
  readonly schedule: MatchGame[];
  constructor(schedule: MatchGame[] = []) {
    this.schedule = [...schedule];
  }
  contracts(_v: string, cs: readonly VenueContract[]) {
    this.contractRows.push(...cs);
    return Promise.resolve();
  }
  statsRows: VenueContract[] = [];
  stats(_v: string, cs: readonly VenueContract[]) {
    this.statsRows.push(...cs);
    return Promise.resolve();
  }
  statuses(_v: string, rows: readonly StatusRow[]) {
    this.statusRows.push(...rows);
    return Promise.resolve();
  }
  mappings(_v: string, rs: readonly MappingResult[]) {
    this.mappingRows.push(...rs);
    return Promise.resolve();
  }
  book(s: BookSnapshot, source: "rest" | "stream") {
    this.books.push({ s, source });
    return Promise.resolve();
  }
  top(_v: string, contractId: string, top: TopOfBook, venueTs: number, receivedAt: number) {
    this.tops.push({ contractId, top, venueTs, receivedAt });
    return Promise.resolve();
  }
  trade(_v: string, contractId: string, trade: LastTrade, receivedAt: number) {
    this.trades.push({ contractId, trade, receivedAt });
    return Promise.resolve();
  }
  heartbeat(_v: string, h: Heartbeat) {
    this.heartbeats.push(h);
    return Promise.resolve();
  }
  incident(_v: string, i: Incident) {
    this.incidents.push(i);
    return Promise.resolve();
  }
  games() {
    return Promise.resolve(this.schedule);
  }
}
