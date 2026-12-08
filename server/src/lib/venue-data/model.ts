/**
 * Task 012 (D-164) — the one data model every prediction-market venue is
 * normalized into: contracts, prices, order books, statistics, status.
 *
 * Conventions:
 *  - **Probability.** Every price is a probability in [0, 1] (the price of
 *    a contract that pays 1 if its outcome happens). The venue's own string
 *    is kept beside it, so nothing is lost to a float.
 *  - **Size.** Book sizes are in contracts *and* in dollars: dollars at a
 *    level = price × contracts for a venue whose contract pays $1.
 *  - **Time.** Unix milliseconds, UTC. `venueTs` is the venue's own
 *    timestamp, `receivedAt` ours. A value without a timestamp is never
 *    stored or shown.
 *  - **Venues.** Only the venues D-164 approved are in `VenueId`; adding one
 *    is a type change that needs its own decision. Kalshi is in the type
 *    because the owner signed off the venue-gap recorder for both venues
 *    (2026-12-07), but nothing reads or stores Kalshi data unless the
 *    two-key gate in `kalshi/gate.ts` opens: the owner's switch and a
 *    recorded written authorization from Kalshi (D-164 item 4).
 */

/** Venues with an adapter (Kalshi's runs only behind `kalshi/gate.ts`). */
export const VENUE_IDS = ["polymarket", "kalshi"] as const;
export type VenueId = (typeof VENUE_IDS)[number];

export const CONTRACT_STATUSES = ["open", "paused", "closed", "settled"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

/** The market families Task 012 maps (D-164 item 2): nothing else is read. */
export const MARKET_KINDS = ["moneyline", "spread", "total"] as const;
export type MarketKind = (typeof MARKET_KINDS)[number];

/** How a venue quotes price: Polymarket posts USD per $1 share, as a decimal string. */
export type PriceUnit = "usd_per_share";

/** A price as the venue posted it, and as a probability. */
export interface Price {
  prob: number;
  native: string;
  unit: PriceUnit;
}

/** One price level. */
export interface BookLevel {
  price: Price;
  sizeContracts: number;
  sizeUsd: number;
}

/** Bids best (highest) first; asks best (lowest) first. */
export interface OrderBook {
  bids: readonly BookLevel[];
  asks: readonly BookLevel[];
}

export interface TopOfBook {
  bestBid: number | null;
  bestAsk: number | null;
  /** (bid + ask) / 2 when both sides exist, else null. */
  mid: number | null;
  /** ask − bid when both sides exist, else null. */
  spread: number | null;
  bidSizeContracts: number | null;
  askSizeContracts: number | null;
}

export interface LastTrade {
  price: Price;
  sizeContracts: number | null;
  at: number;
}

/** A point-in-time book for one contract. */
export interface BookSnapshot {
  venue: VenueId;
  marketId: string;
  contractId: string;
  book: OrderBook;
  venueTs: number;
  receivedAt: number;
  /** The venue's sequence number, where it gives one (Polymarket does not). */
  seq: number | null;
  /** The venue's book hash, where it gives one. */
  hash: string | null;
  tickSize: number | null;
  lastTrade: LastTrade | null;
}

/** Venue statistics; null where the venue does not publish the figure. */
export interface MarketStats {
  volume24hUsd: number | null;
  volumeTotalUsd: number | null;
  openInterest: number | null;
  tradeCount: number | null;
  liquidityUsd: number | null;
}

export interface TeamRef {
  /** Full name as the venue spells it ("Miami Dolphins"). */
  name: string;
  /** The venue's short label ("Dolphins"). */
  alias: string;
}

/**
 * One venue contract: the thing whose YES pays. On Polymarket a market has
 * two outcome tokens and each token is a contract; its YES is the token's
 * own outcome label.
 */
export interface VenueContract {
  venue: VenueId;
  /** The venue's event (Polymarket: the Gamma event slug). */
  eventId: string;
  /** The venue's market (Polymarket: the conditionId). */
  marketId: string;
  /** The venue's contract (Polymarket: the CLOB token id). */
  contractId: string;
  title: string;
  marketKind: MarketKind;
  /** The outcome this contract's YES represents, verbatim ("Dolphins", "Over"). */
  outcomeLabel: string;
  /** Spread handicap or total line, as the venue states it; null for a moneyline. */
  line: number | null;
  /** The settlement wording, verbatim. */
  rawWording: string;
  status: ContractStatus;
  /** Kickoff as the venue states it, unix ms; null when absent. */
  startsAt: number | null;
  home: TeamRef;
  away: TeamRef;
  tickSize: number | null;
  minOrderSize: number | null;
  stats: MarketStats;
  venueUpdatedAt: number | null;
  /**
   * The venue's own best ask − best bid at discovery, used only to choose
   * which lines to follow (`main-lines.ts`); never stored, never shown.
   */
  quotedSpread: number | null;
  /** The venue's settlement and trading fields, as its API publishes them (Task 013). */
  apiRules: ApiRules;
  /** The fee parameters the venue publishes for this market (Task 016's schedule monitor). */
  publishedFees?: PublishedFees;
  /**
   * The settlement result when discovery already sees it (Kalshi lists a
   * settled market's value); stored with the status change. Absent: unknown.
   */
  result?: SettlementResult | null;
}

/** A market's fee parameters as the venue API publishes them. Null when absent. */
export interface PublishedFees {
  feeType: string | null;
  enabled: boolean | null;
  rate: number | null;
  exponent: number | null;
  takerOnly: boolean | null;
  rebateRate: number | null;
}

/** Settlement and trading fields a venue API publishes per market (Task 013). Null when absent. */
export interface ApiRules {
  /** The venue's own market id (Polymarket: the Gamma market id, used for clarifications). */
  marketRef: string | null;
  resolutionSource: string | null;
  resolutionMechanism: string | null;
  resolvedBy: string | null;
  oracleBondUsd: number | null;
  challengeSeconds: number | null;
  /** What the venue does when no outcome applies (Polymarket: `equal_split`). */
  fallbackResolution: string | null;
  clearBookOnStart: boolean | null;
  inPlayDelaySeconds: number | null;
  feeType: string | null;
  endDate: number | null;
  resolutionStatuses: string[];
}

/** The settlement result of a contract's YES. */
export type SettlementResult = "yes" | "no" | "half";
