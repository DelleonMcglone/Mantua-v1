/**
 * Market aggregator — the production readers, in one place so the route
 * and both chat surfaces share them (and the venues' one-minute cache).
 * Tests inject their own.
 */
import { db } from "../../db/client.ts";
import { env } from "../../env.ts";
import { ARC_CHAIN_ID } from "../chains.ts";
import { sharedCache } from "../shared-cache.ts";
import { makeSportsToolsDb } from "../sports/agent-sports-tools.ts";
import { quoteMarketTrade } from "../sports/market-trade-build.ts";
import { readProductionVenues } from "../sports/venue-fetchers.ts";
import type { AggregatorDeps } from "./aggregate.ts";
import { readScheduleVenues } from "../schedule/venue-prices.ts";
import {
  fetchKalshiCandles,
  fetchKalshiMarketCandles,
  fetchPolymarketHistory,
  fetchPolymarketTokenHistory,
} from "./history-fetch.ts";
import { readScheduleGame, readScheduleGames } from "./schedule-db.ts";

let cached: AggregatorDeps | null = null;

export function productionAggregatorDeps(): AggregatorDeps {
  cached ??= {
    dbx: makeSportsToolsDb(db),
    readVenues: readProductionVenues,
    // The trade ticket's own quote: the same builder, the pool's own fee.
    mantuaQuote: async (a) => {
      const q = await quoteMarketTrade({ ...a, direction: "buy", chainId: ARC_CHAIN_ID });
      return {
        amountOutRaw: q.quote.amountOut,
        feeUsdcRaw: q.fee.feeUsdcRaw,
        ratePips: q.fee.ratePips,
      };
    },
    polymarketHistory: (slug, side) => fetchPolymarketHistory(slug, side),
    kalshiCandles: (ticker, abbr, nowMs) => fetchKalshiCandles(ticker, abbr, nowMs),
    appUrl: env.PUBLIC_APP_URL,
    memo: (key, ttlMs, compute) => sharedCache.getOrCompute(key, ttlMs, compute),
    // D-183 — every other league, from its stored games and its own venue series.
    schedule: {
      games: (nowMs, league) => readScheduleGames(db, nowMs, league),
      game: (id, league) => readScheduleGame(db, id, league),
      venues: (league) => readScheduleVenues(league),
      polymarketTokenHistory: (token) => fetchPolymarketTokenHistory(token),
      kalshiMarketCandles: (ticker, nowMs) => fetchKalshiMarketCandles(ticker, nowMs),
    },
  };
  return cached;
}
