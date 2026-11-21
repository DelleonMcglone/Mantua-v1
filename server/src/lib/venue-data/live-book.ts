/**
 * Task 012 (D-164) — one contract's live book as a pure state machine:
 * a REST or stream snapshot, then deltas. Each step returns the new state
 * and what to record (top-of-book changes, trades, resyncs, ignored
 * messages).
 *
 * Order rules: a message older than the newest one applied is out of
 * order, counted and ignored (equal timestamps are allowed: one frame, one
 * ms). While a book waits for a resync, deltas are ignored; a fresh
 * snapshot clears it. Gap rules are in `live-delta.ts`, state and
 * staleness in `live-state.ts`.
 */

import type { VenueEvent } from "./adapter.ts";
import { applyDelta, withBook } from "./live-delta.ts";
import { ignore, resync, type LiveBook, type StepResult } from "./live-state.ts";
import type { LastTrade } from "./model.ts";

export { emptyLive, isStale, markDisconnected } from "./live-state.ts";
export type { LiveBook, LiveOutput, StepResult } from "./live-state.ts";

/**
 * Apply one event for this contract.
 * @param s the contract's current state
 * @param e an event whose contractId is this contract's
 * @returns the new state and what to record
 */
export function step(s: LiveBook, e: VenueEvent): StepResult {
  switch (e.type) {
    case "book": {
      // A book waiting for a resync takes the fresh snapshot whatever its
      // venue time: Polymarket stamps a REST book with its last change, not
      // with the request, so it can be older than deltas already seen.
      if (s.resync === null && s.lastVenueTs !== null && e.snapshot.venueTs < s.lastVenueTs) {
        return ignore(s, "out_of_order", true);
      }
      return withBook(
        { ...s, resync: null },
        e.snapshot,
        e.snapshot.venueTs,
        e.snapshot.receivedAt,
      );
    }
    case "level":
    case "top": {
      if (s.lastVenueTs !== null && e.venueTs < s.lastVenueTs)
        return ignore(s, "out_of_order", true);
      if (s.resync !== null) return ignore(s, "awaiting_resync");
      if (s.snapshot === null) return resync(s, "no_book");
      return applyDelta(s, s.snapshot, e);
    }
    case "trade": {
      const trade: LastTrade = {
        price: { prob: e.price, native: e.native, unit: "usd_per_share" },
        sizeContracts: e.sizeContracts,
        at: e.venueTs,
      };
      return {
        state: { ...s, lastTrade: trade },
        outputs: [{ type: "trade", contractId: s.contractId, trade }],
      };
    }
    case "tick":
      return {
        state: s.snapshot ? { ...s, snapshot: { ...s.snapshot, tickSize: e.tickSize } } : s,
        outputs: [],
      };
    case "status":
      return { state: { ...s, status: e.status }, outputs: [] };
    case "settled":
      return { state: { ...s, settled: e.result, status: "settled" }, outputs: [] };
  }
}
