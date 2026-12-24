/**
 * EXEC-03 — the venue execution adapter interface: quotes, orders,
 * cancellations, fills, balances and what reconciliation reads.
 *
 * SIMULATION ONLY. No external venue is approved for execution (no legal
 * clearance, no venue authorization, no security review), so the adapter
 * type carries the literal `mode: "simulation"` and the only implementation
 * in this module is the in-memory simulated venue (`sim-venue.ts`). Nothing
 * here opens a connection, signs, holds a credential or reads configuration.
 *
 * Units (exact, no floating point in money):
 *  - a price is a whole number of millionths of a dollar per contract
 *    (`venue-data/units.ts` keeps probabilities to six decimals; this is
 *    the same grid as an integer);
 *  - a quantity is a whole number of contracts;
 *  - money is a whole number of millionths of a dollar, so
 *    notional = price × quantity exactly.
 * Times are unix milliseconds from an injected clock.
 */

import type { FeeParams } from "../costs/schedule.ts";

/** Millionths of a dollar (money), or of a dollar per contract (price). */
export type Micro = bigint;

export type Side = "buy" | "sell";
/** IOC: fill what crosses now, cancel the rest. GTC: the rest stays on the book. */
export type Tif = "IOC" | "GTC";

export interface Clock {
  now(): number;
}

/** One price level: a price and whole contracts available at it. */
export interface Level {
  readonly priceMicro: Micro;
  readonly qty: bigint;
}

/**
 * A call that did not return an answer.
 *  - `outage`: the venue was not reached; the request was not processed.
 *  - `timeout`: no answer arrived; the request may or may not have been
 *    processed. The caller cannot tell which.
 */
export interface VenueError {
  readonly ok: false;
  readonly error: "outage" | "timeout";
  readonly detail: string;
}
export type VenueResult<T> = { readonly ok: true; readonly value: T } | VenueError;

export interface VenueQuote {
  readonly venueId: string;
  readonly mode: "simulation";
  readonly contractId: string;
  /** Highest first. */
  readonly bids: readonly Level[];
  /** Lowest first. */
  readonly asks: readonly Level[];
  readonly quotedAt: number;
  /** The quote must not be acted on at or after this time. */
  readonly expiresAt: number;
  /** The fee rules in force (Task 016 data); null when the venue has none on record. */
  readonly feeParams: FeeParams | null;
  readonly feeScheduleRef: string;
  /** How long after a fill the venue treats the trade as final. */
  readonly settlementMs: number;
}

export interface OrderRequest {
  /** The caller's idempotency key; the venue reports it back on every record. */
  readonly clientOrderId: string;
  readonly contractId: string;
  readonly side: Side;
  readonly qty: bigint;
  /** Never pay more (buy) or accept less (sell) than this. Always required. */
  readonly limitPriceMicro: Micro;
  readonly tif: Tif;
}

export type VenueOrderStatus = "open" | "filled" | "cancelled" | "rejected";

export interface VenueOrder {
  readonly venueOrderId: string;
  readonly clientOrderId: string;
  readonly contractId: string;
  readonly side: Side;
  readonly qty: bigint;
  readonly limitPriceMicro: Micro;
  readonly tif: Tif;
  readonly status: VenueOrderStatus;
  readonly filledQty: bigint;
  readonly rejectReason: string | null;
  readonly acceptedAt: number;
}

export interface SubmitAck {
  readonly order: VenueOrder;
  /** True when the venue already held an order under this client order id and returned it. */
  readonly duplicate: boolean;
}

export interface VenueFill {
  /** The venue's own record id: the deduplication key. */
  readonly fillId: string;
  readonly venueOrderId: string;
  readonly clientOrderId: string;
  readonly contractId: string;
  readonly side: Side;
  readonly qty: bigint;
  readonly priceMicro: Micro;
  readonly feeMicro: Micro;
  readonly liquidity: "taker" | "maker";
  readonly at: number;
}

/** The venue's record feed. A record may be delivered more than once (a new `seq`, the same id). */
export type VenueEvent =
  | {
      readonly seq: number;
      readonly type: "ack";
      readonly venueOrderId: string;
      readonly clientOrderId: string;
      readonly at: number;
    }
  | { readonly seq: number; readonly type: "fill"; readonly fill: VenueFill };

export interface VenueBalances {
  /** All cash, including what open buy orders reserve. */
  readonly cashMicro: Micro;
  readonly reservedCashMicro: Micro;
  /** Contracts held, by contract id (zero holdings omitted). */
  readonly positions: Readonly<Record<string, bigint>>;
  /** Contracts that open sell orders reserve, by contract id. */
  readonly reservedPositions: Readonly<Record<string, bigint>>;
  readonly asOf: number;
}

export interface CancelOutcome {
  readonly status: "cancelled" | "already_closed" | "not_found";
  /** The order as the venue described it in the cancel answer; a later fill report can supersede it. */
  readonly order: VenueOrder | null;
}

/**
 * One venue, for execution. `mode` is the literal "simulation": there is no
 * other member of the type, and the executor also checks at run time that
 * the object came from `createSimulatedVenue`. The router never sees a venue
 * object: it is given quotes and checks each quote's `mode`.
 *
 * Every call must end in a bounded time, with an error if need be, as those of
 * `ExecLogStore` must: the executor has no timer of its own. A call that never
 * ends keeps whatever waits for it from returning, an emergency stop included.
 */
export interface VenueExecutionAdapter {
  readonly mode: "simulation";
  readonly venueId: string;
  /**
   * Whether the venue refuses a second order under a client order id it has
   * seen (it returns the first). The executor sends a key again after a
   * timeout only when this is exactly true: without it, a request that timed
   * out can still land after a look-up said "absent", and a re-send would
   * then be a second order. An id the venue rejected must count as seen too:
   * after a rejection the executor takes an earlier request under the id as
   * unable to land.
   */
  readonly uniqueClientOrderIds: boolean;
  /** The fee rules the venue charges by: what the executor counts an unfilled order's fee from. */
  readonly feeParams: FeeParams;
  getQuote(contractId: string): Promise<VenueResult<VenueQuote>>;
  submitOrder(req: OrderRequest): Promise<VenueResult<SubmitAck>>;
  withdrawOrder(clientOrderId: string): Promise<VenueResult<CancelOutcome>>;
  /** Every order the venue holds under a client order id (more than one is a duplicate). */
  findOrders(clientOrderId: string): Promise<VenueResult<readonly VenueOrder[]>>;
  listOpenOrders(): Promise<VenueResult<readonly VenueOrder[]>>;
  /** The record feed after a sequence number, oldest first. */
  listEvents(afterSeq: number): Promise<VenueResult<readonly VenueEvent[]>>;
  getBalances(): Promise<VenueResult<VenueBalances>>;
}
