/**
 * Task 027 — the paper engine's order model. Quantities and prices are
 * exact millionths (Task 023's `Micro`). A paper order is the user's own;
 * no agent places one. Nothing here has any path to a venue's trading
 * endpoints: a paper order is filled only by the simulation, against
 * stored books and trades.
 */

import type { Micro } from "../pnl/dec.ts";

/** `live_paper` fills against live books as they arrive; `replay` against recorded ones, in its own accounts. */
export type Mode = "live_paper" | "replay";
export type OrderKind = "market" | "limit";
/** IOC: fill what can be filled at arrival, cancel the rest. FOK: all at arrival or nothing. GTC: rest until filled, cancelled or the market closes. GTD: GTC until `expiresAt`. */
export type TimeInForce = "IOC" | "FOK" | "GTC" | "GTD";
export const ORDER_STATES = [
  "new",
  "accepted",
  "rejected",
  "partially_filled",
  "filled",
  "cancelled",
  "expired",
] as const;
export type OrderState = (typeof ORDER_STATES)[number];
export const TERMINAL: readonly OrderState[] = ["rejected", "filled", "cancelled", "expired"];

/** Why an account that was reset takes no order; its simulated runs are refused with it too. */
export const ARCHIVED = "the paper account is archived (reset): orders go to its replacement";

export interface OrderRequest {
  accountId: string;
  contractId: string;
  side: "buy" | "sell";
  kind: OrderKind;
  quantity: Micro;
  /** Required for a limit order; none for a market order. */
  limitPrice: Micro | null;
  tif: TimeInForce;
  /** For GTD. */
  expiresAt: number | null;
  /** The Task 020 call and Task 021 thesis version the order follows, where one exists. */
  links: {
    callId?: number;
    thesisId?: number;
    preview?: { id: string; call: string; againstCall: boolean };
  } | null;
  /** The confirmed Task 028 trade preview the order comes from; required for every live paper order. */
  previewId: string | null;
}

export interface Order extends OrderRequest {
  id: string;
  venue: string;
  mode: Mode;
  placedAt: number;
  settingsVersion: number;
}

/** An order as the engine works it: what has filled and whether its taker part has run. */
export interface WorkingOrder extends Order {
  state: OrderState;
  filled: Micro;
  /** The taker part has executed (or was not needed): what is left rests or is done. */
  arrived: boolean;
  /** Contracts displayed at the order's price when it began resting (for the optimism check). */
  queueAhead: Micro | null;
  /**
   * What a buy may still spend: the reserve at placement, which is what the limits counted, for the
   * part not yet filled. A price or a fee schedule can move after placement. Absent for a sell; null
   * when the reserve is not known (nothing fills).
   */
  budget?: Micro | null;
}

export type FillRule = "book_walk" | "trade_through" | "at_limit_share" | "price_past";

export interface SimFill {
  orderId: string;
  accountId: string;
  contractId: string;
  side: "buy" | "sell";
  at: number;
  price: Micro;
  quantity: Micro;
  liquidity: "taker" | "maker";
  rule: FillRule;
  fee: Micro;
  feeVersion: number | null;
  /** The book walked or watched, by our receive time; null for a fill from a trade. */
  bookReceivedAt: number | null;
  /** The trade a resting fill came from. */
  tradeId: number | null;
  /** The book level the fill took depth from (own impact), when it took any. */
  took: { side: "ask" | "bid"; price: Micro } | null;
}

export interface Transition {
  orderId: string;
  at: number;
  state: OrderState;
  reason: string;
  filled: Micro;
}

/** The book side an order takes from: a buy takes asks, a sell takes bids. */
export const sideOfBook = (side: "buy" | "sell"): "ask" | "bid" => (side === "buy" ? "ask" : "bid");
