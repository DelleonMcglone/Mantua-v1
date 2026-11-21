/**
 * Task 012 (D-164) — the venue adapter interface. Every venue is one
 * adapter; the core (book maintenance, gap and staleness handling,
 * storage, queries) never sees a venue's wire format.
 *
 * Read-only by construction: the interface has no method that places,
 * cancels or signs anything, and an adapter receives no wallet and no
 * trading credential.
 */

import type {
  BookSnapshot,
  ContractStatus,
  PriceUnit,
  SettlementResult,
  VenueContract,
  VenueId,
} from "./model.ts";

/** How the venue lets a consumer tell that it missed a message. */
export type SequenceModel =
  /** Contiguous sequence numbers (a gap is a jump). */
  | "seq"
  /** No sequence numbers: book hashes, timestamps and best bid/ask echoes. */
  | "hash"
  /** Chain state: block numbers. */
  | "block";

export interface VenueCapabilities {
  sequence: SequenceModel;
  /** Whether `stream` exists. */
  hasStream: boolean;
  priceUnit: PriceUnit;
  /** A book with no message for this long is stale (documented per venue). */
  stalenessMs: number;
  /** Most tokens one REST batch call accepts. */
  maxBatch: number;
}

/** A normalized live event. Prices are probabilities, times unix ms. */
export type VenueEvent =
  | { type: "book"; snapshot: BookSnapshot }
  | {
      type: "level";
      contractId: string;
      side: "bid" | "ask";
      price: number;
      native: string;
      sizeContracts: number;
      venueTs: number;
      receivedAt: number;
      /** The venue's own best bid / ask after this change, when it echoes them. */
      expectBestBid: number | null;
      expectBestAsk: number | null;
    }
  | {
      /** The venue's own best bid / ask: a check on the locally kept book. */
      type: "top";
      contractId: string;
      bestBid: number | null;
      bestAsk: number | null;
      venueTs: number;
      receivedAt: number;
    }
  | {
      type: "trade";
      contractId: string;
      price: number;
      native: string;
      sizeContracts: number | null;
      venueTs: number;
      receivedAt: number;
    }
  | { type: "tick"; contractId: string; tickSize: number; venueTs: number; receivedAt: number }
  | {
      type: "status";
      contractId: string;
      status: ContractStatus;
      venueTs: number;
      receivedAt: number;
    }
  | {
      type: "settled";
      contractId: string;
      result: SettlementResult;
      venueTs: number;
      receivedAt: number;
    };

export interface StreamHandle {
  /** Stop the stream and release the connection. */
  close(): void;
}

/** The stream reports transport facts the core turns into resyncs and incidents. */
export type StreamNotice =
  | { type: "connected"; at: number }
  | { type: "disconnected"; at: number; reason: string }
  | { type: "malformed"; at: number; detail: string };

export interface VenueAdapter {
  venue: VenueId;
  capabilities: VenueCapabilities;
  /**
   * The venue's contracts for NFL games kicking off inside the window.
   * @param window unix ms bounds on the venue's stated kickoff
   * @returns contracts in the approved market families, with raw wording
   */
  discover(window: { from: number; to: number }): Promise<VenueContract[]>;
  /**
   * Full books by REST: the first state, the fallback and the recovery path.
   * @param contractIds venue contract ids, at most `capabilities.maxBatch`
   */
  snapshot(contractIds: readonly string[]): Promise<BookSnapshot[]>;
  /**
   * A live stream of normalized events; absent for REST-only venues.
   * @param contractIds the contracts to follow
   * @param onEvent receives every normalized event
   * @param onNotice receives connection facts
   */
  stream?(
    contractIds: readonly string[],
    onEvent: (e: VenueEvent) => void,
    onNotice: (n: StreamNotice) => void,
  ): StreamHandle;
}
