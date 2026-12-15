/**
 * Market aggregator (beta iteration 1, 2026-12) — the wire shapes. One
 * search, the same team's market on every supported platform, each with
 * its price, its fees and its history. The client mirrors these in
 * `client/src/features/aggregator/aggregator-core.ts`.
 *
 * Rules carried here: read-only (no orders anywhere else, D-167); a price
 * on another platform is a reference, never an edge; a number the data did
 * not return is null and says why, never an estimate.
 */

export const PLATFORMS = ["mantua", "polymarket", "kalshi"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const PLATFORM_LABEL: Record<Platform, string> = {
  mantua: "Mantua",
  polymarket: "Polymarket",
  kalshi: "Kalshi",
};

/** D-183 — "draw" is a soccer game's Draw market, off the NFL only. */
export type Side = "home" | "away" | "draw";
export type SideReason = "named in the search" | "chosen" | "sportsbook favourite" | "home team";

/** The fee rule a platform applies, with where it was read. */
export interface FeeSummary {
  /** One sentence a trader can check against the source. */
  rule: string;
  sources: string[];
  /** The stored schedule version (Polymarket, Kalshi); null for Mantua's pool. */
  scheduleVersion: number | null;
  /** False when the rates in `rule` were not read first-hand from the
   *  platform's own fee document (or await review): say so wherever shown. */
  ratesConfirmed: boolean;
  /** The document the rates came from, when the schedule names one. */
  rateSource: string | null;
  /** What about this rule was not confirmed first-hand, or null. */
  caveat: string | null;
}

/** What buying `stakeUsd` of the side costs on one platform, fees included. */
export type StakeCost =
  | {
      available: true;
      stakeUsd: number;
      /** Contracts bought; each pays $1 if the team wins. */
      contracts: number;
      /** The price per contract the cost was worked at, 0 to 1. */
      priceUsed: number;
      priceBasis: "ask" | "quoted price" | "pool quote";
      /** contracts x priceUsed. */
      notionalUsd: number;
      feeUsd: number;
      /** What leaves the account. Polymarket, Kalshi: notional + fee, which
       *  can be under OR over the stake. Mantua: the stake, fee inside. */
      totalUsd: number;
      /** totalUsd / contracts: the all-in price per contract. */
      effectivePrice: number;
      note: string;
    }
  | { available: false; reason: string };

export interface PlatformVolume {
  value: number;
  unit: "usd" | "contracts";
  window: "24h" | "all time";
}

export type PlatformMarket =
  | {
      platform: Platform;
      label: string;
      status: "ok";
      marketTitle: string;
      marketId: string;
      url: string;
      /** Price of the searched team, bps; null when no price was returned. */
      priceBps: number | null;
      priceBasis: string;
      bidBps: number | null;
      askBps: number | null;
      /** ask - bid, bps; null where the platform has no order book or did not return one. */
      spreadBps: number | null;
      liquidityUsd: number | null;
      volume: PlatformVolume | null;
      /** What `url` opens: this market, or the platform's list of games. */
      urlKind: "market" | "listing";
      /** When the price shown was read from the platform (`read`) or
       *  captured from Mantua's pool (`capture`); null when not recorded.
       *  Never a platform's "record last changed" time. */
      priceAsOf: string | null;
      priceAsOfBasis: "read" | "capture";
      /** The game is in play: the platform says so, or (Kalshi, which
       *  publishes no flag) Mantua's schedule does. */
      live: boolean;
      fee: FeeSummary;
      cost: StakeCost;
      notes: string[];
    }
  | { platform: Platform; label: string; status: "no_market"; note: string }
  | { platform: Platform; label: string; status: "unavailable"; note: string };

export interface GameComparison {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  kickoffEastern: string;
  phase: "pregame" | "live" | "final" | "postponed";
  /** Every platform row is for THIS team to win. */
  team: string;
  opponent: string;
  side: Side;
  /** Why this side: named first in the search, picked by the reader, the sportsbook favourite, or the home team. */
  sideReason: SideReason;
  /** One entry per supported platform, in PLATFORMS order, never omitted. */
  platforms: PlatformMarket[];
  /** Path of this game's price history for the same team (JSON; add `&format=csv` for a file). */
  historyPath: string;
  /** D-183 — the game's league; absent on the NFL. */
  league?: string;
  /** D-183 — the search that prices this game's Draw (soccer only). */
  drawQuery?: string;
  /** D-183 — the search that prices a team, from the Draw's result. */
  teamQuery?: string;
  /** D-183 — the game's start, unix seconds, to open it on its league page. */
  startsAtSec?: number;
}

export type AggregateResult =
  | {
      status: "ok";
      query: string;
      league: string;
      stakeUsd: number;
      checkedAt: string;
      results: GameComparison[];
      notes: string[];
    }
  | { status: "no_match"; query: string; league: string; note: string };

/** One point of a price series: the SAME team on every platform. */
export interface SeriesPoint {
  /** ISO 8601, UTC. */
  t: string;
  /** Price of the team to win, 0 to 1. */
  price: number;
}

export type PlatformSeries =
  | {
      platform: Platform;
      label: string;
      status: "ok";
      /** What a point is on this platform (trade, book mid, pool price). */
      basis: string;
      source: string;
      points: SeriesPoint[];
    }
  | { platform: Platform; label: string; status: "no_market" | "unavailable"; note: string };

export type HistoryResult =
  | {
      status: "ok";
      providerEventId: string;
      matchup: string;
      team: string;
      side: Side;
      checkedAt: string;
      series: PlatformSeries[];
      notes: string[];
    }
  | { status: "not_found"; note: string };

export const AGGREGATOR_NOTES = [
  "Every row is the same team to win. Prices are what each platform returned when this was read; they are references for comparing where to trade, not a recommendation and not an edge.",
  "Cost for the stake is worked at the ask (or the quoted price where no ask was returned) before any price impact from the order's own size: Polymarket's and Kalshi's order books are not walked here.",
  "On Polymarket and Kalshi the stake sets how many contracts are bought and the fee is charged on top, so the total can be under or over the stake. On Mantua the fee comes out of the stake, so the total is the stake.",
  "Mantua reads these platforms and places no orders on them.",
] as const;
