/**
 * Task 012 (D-164) — one contract's live state, its outputs, and the
 * staleness rule. A book is stale when it has no snapshot, is waiting for
 * a resync, or nothing confirmed it within the venue's threshold
 * (`VenueCapabilities.stalenessMs`). Stale data is never shown as current.
 */

import type {
  BookSnapshot,
  ContractStatus,
  LastTrade,
  SettlementResult,
  TopOfBook,
} from "./model.ts";

export interface LiveBook {
  contractId: string;
  snapshot: BookSnapshot | null;
  top: TopOfBook | null;
  lastVenueTs: number | null;
  /** Our receive time of the last applied message, unix ms. */
  heardAt: number | null;
  resync: string | null;
  outOfOrder: number;
  lastTrade: LastTrade | null;
  status: ContractStatus | null;
  settled: SettlementResult | null;
}

export type LiveOutput =
  | { type: "top"; contractId: string; top: TopOfBook; venueTs: number; receivedAt: number }
  | { type: "resync"; contractId: string; reason: string }
  | { type: "ignored"; contractId: string; reason: string }
  | { type: "trade"; contractId: string; trade: LastTrade };

export interface StepResult {
  state: LiveBook;
  outputs: LiveOutput[];
}

/**
 * A contract with nothing known yet.
 * @param contractId the venue contract id
 */
export const emptyLive = (contractId: string): LiveBook => ({
  contractId,
  snapshot: null,
  top: null,
  lastVenueTs: null,
  heardAt: null,
  resync: null,
  outOfOrder: 0,
  lastTrade: null,
  status: null,
  settled: null,
});

/**
 * Enter resync: deltas are ignored until a fresh snapshot.
 * @param s the state
 * @param reason why (no_book, best_mismatch, crossed_after_delta, disconnected)
 */
export const resync = (s: LiveBook, reason: string): StepResult => ({
  state: { ...s, resync: reason },
  outputs: [{ type: "resync", contractId: s.contractId, reason }],
});

/**
 * Ignore a message, counting it when it arrived out of order.
 * @param s the state
 * @param reason why
 * @param late true for an out-of-order message
 */
export const ignore = (s: LiveBook, reason: string, late = false): StepResult => ({
  state: late ? { ...s, outOfOrder: s.outOfOrder + 1 } : s,
  outputs: [{ type: "ignored", contractId: s.contractId, reason }],
});

/**
 * A lost connection: the book can no longer be trusted until a fresh snapshot.
 * @param s the contract's state
 */
export const markDisconnected = (s: LiveBook): LiveBook => ({ ...s, resync: "disconnected" });

/**
 * Is this book stale?
 * @param s the contract's state
 * @param now unix ms
 * @param staleMs the venue's threshold
 */
export function isStale(s: LiveBook, now: number, staleMs: number): boolean {
  return (
    s.snapshot === null || s.resync !== null || s.heardAt === null || now - s.heardAt > staleMs
  );
}
