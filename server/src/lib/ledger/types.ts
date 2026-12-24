/**
 * Task 022 — the portfolio ledger's types. One append-only list of money
 * and position events per account is the single source of truth;
 * balances and positions are derived from it and never stored. Paper and
 * live accounts are separate accounts and are never added together.
 * Read-only for venues: nothing here places, changes or cancels an order
 * or moves money.
 */

export type AccountType = "paper" | "live";
export interface Account {
  id: string;
  type: AccountType;
  venue: string;
  /** The currency the venue holds the account in (USDC for Polymarket; USD for paper dollars). */
  currency: string;
  label: string;
}

export const EVENT_TYPES = [
  "deposit",
  "withdrawal",
  "fill",
  "fee",
  "settlement",
  "refund",
  "transfer",
  "adjustment",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
/** Where an event came from: the venue's own records, the paper engine, or the owner by hand. */
export type Source = "venue" | "paper" | "manual";

/** One event as it is appended. `amount` is the signed cash effect in the account's currency: positive is cash in. */
export interface NewEvent {
  accountId: string;
  venue: string;
  type: EventType;
  /** The contract, for fills, fees on fills, settlements and refunds. */
  contractId: string | null;
  /** Fills, and fees on a fill: which side the fill was. */
  side: "buy" | "sell" | null;
  /** Contracts: filled, settled or voided. */
  quantity: number | null;
  /** Fill price per contract. */
  price: number | null;
  amount: number;
  currency: string;
  /** When it happened at the venue (unix ms). */
  venueTime: number;
  source: Source;
  /** The venue's own record id (a transaction hash and log index, for example); the key that makes ingestion idempotent. */
  venueRecordId: string | null;
  /** The id of the event this one reverses, for a correction. */
  reverses: number | null;
  /** A fee estimated from Task 016's schedule, until the venue's actual fee arrives. */
  estimated: boolean;
  /** Required for a manual adjustment and for a reversal. */
  note: string | null;
  /**
   * The Task 020 call and Task 021 thesis version in force at the trade, where one exists;
   * for a paper event, the paper order, the mode and the simulation settings version (Task 027).
   */
  links: {
    callId?: number;
    thesisId?: number;
    paper?: { orderId: string; mode: string; settingsVersion: number; rule?: string };
    /** The Task 028 trade preview the order was confirmed from, its call, and whether it went against the call. */
    preview?: { id: string; call: string; againstCall: boolean };
  } | null;
}
/** An event as stored: with its ledger id and the time it was recorded. */
export interface LedgerEvent extends NewEvent {
  id: number;
  recordedAt: number;
}

/** `closed` is a position sold out before settlement. */
export type PositionStatus = "open" | "pending settlement" | "settled" | "voided" | "closed";
export interface LedgerPosition {
  accountId: string;
  venue: string;
  contractId: string;
  /** Outcome tokens are bought and held: every position is long the contract. */
  side: "long";
  quantity: number;
  /** Per contract, fees included: Task 023's lots (`pnl/cost-basis.ts`). */
  averageCost: number | null;
  /** What the open lots cost, fees included, in the account's currency: Task 023's lots. */
  costBasis: number;
  /** The lot method the cost figures were computed under (Task 023's `lotMethod` setting). */
  lotMethod: "fifo" | "average";
  /** When the current open quantity was first opened. */
  openedAt: number | null;
  /** What is held by the day it was bought (first bought, first sold), summing to `quantity` and `costBasis`. */
  bought: { at: number; quantity: number; cost: number }[];
  status: PositionStatus;
  /** Proceeds of sells, settlements and voids less the lots they closed and fees: Task 023's realized P&L. */
  realized: number;
  /** More was sold than the ledger holds, or a fee had nothing to join: an event is missing. */
  inconsistent: boolean;
  links: NewEvent["links"];
}
