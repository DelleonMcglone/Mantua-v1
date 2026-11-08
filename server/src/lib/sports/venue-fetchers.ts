/**
 * Task 112 — the production readers for the prediction-market venues, in
 * one place so every caller (analysis, slate scan, prices tool, research)
 * shares the one-minute cache. Tests inject their own.
 */
import { fetchKalshiNflGames } from "./kalshi.ts";
import { fetchPolymarketNflGames } from "./polymarket.ts";
import {
  readVenuesCached,
  type Venue,
  type VenueFetchers,
  type VenueSet,
} from "./prediction-markets.ts";

export const PRODUCTION_VENUE_FETCHERS: VenueFetchers = {
  polymarket: (league) => fetchPolymarketNflGames(fetch, league),
  kalshi: () => fetchKalshiNflGames(fetch),
};

export const ALL_VENUES: readonly Venue[] = ["polymarket", "kalshi"];

/** Both venues, cached a minute; failures become notes, never throws. */
export function readProductionVenues(league = "nfl"): Promise<VenueSet> {
  return readVenuesCached(PRODUCTION_VENUE_FETCHERS, ALL_VENUES, league);
}

export type VenueReader = (league: string) => Promise<VenueSet>;
