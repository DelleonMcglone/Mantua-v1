/**
 * Task 012 (D-164) — where the feed writes. The Postgres implementation is
 * `store.ts`; tests use an in-memory one. Every write is append-only except
 * contracts and mappings, which hold the current state.
 */

import type { MatchGame } from "../odds/game-match.ts";
import type { MappingResult } from "./mapping.ts";
import type {
  BookSnapshot,
  ContractStatus,
  LastTrade,
  SettlementResult,
  TopOfBook,
  VenueContract,
  VenueId,
} from "./model.ts";

export interface StatusRow {
  contractId: string;
  status: ContractStatus;
  result: SettlementResult | null;
  at: number;
}

export interface Heartbeat {
  at: number;
  connected: boolean;
  contracts: number;
  fresh: number;
  staleContractIds: string[];
}

export type IncidentKind =
  | "connected"
  | "disconnected"
  | "resync"
  | "stale"
  | "malformed"
  | "rest_error";

export interface Incident {
  at: number;
  kind: IncidentKind;
  contractId: string | null;
  detail: string | null;
}

export interface FeedSink {
  /** Upsert contracts, first seen at `at`. */
  contracts(venue: VenueId, cs: readonly VenueContract[], at: number): Promise<void>;
  /** Append these contracts' venue statistics, observed at `at`. */
  stats(venue: VenueId, cs: readonly VenueContract[], at: number): Promise<void>;
  statuses(venue: VenueId, rows: readonly StatusRow[]): Promise<void>;
  mappings(venue: VenueId, rs: readonly MappingResult[]): Promise<void>;
  book(s: BookSnapshot, source: "rest" | "stream"): Promise<void>;
  top(
    venue: VenueId,
    contractId: string,
    top: TopOfBook,
    venueTs: number,
    receivedAt: number,
  ): Promise<void>;
  trade(venue: VenueId, contractId: string, trade: LastTrade, receivedAt: number): Promise<void>;
  heartbeat(venue: VenueId, h: Heartbeat): Promise<void>;
  incident(venue: VenueId, i: Incident): Promise<void>;
  /** The canonical schedule with kickoffs inside the window (Task 001). */
  games(window: { from: number; to: number }): Promise<MatchGame[]>;
}
