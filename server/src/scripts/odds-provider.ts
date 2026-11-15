/**
 * Task 001 (D-152) — the provider built from the environment. The key is
 * read from `env` and handed to the client; it is never logged or echoed.
 */

import { env } from "../env.ts";
import { TheOddsApi } from "../lib/odds/the-odds-api.ts";

/** The provider from the environment, or an explanation of what is missing. */
export function providerFromEnv(): TheOddsApi {
  if (!env.ODDS_API_KEY) {
    console.error("ODDS_API_KEY is not set; see server/.env.example. Nothing was fetched.");
    process.exit(1);
  }
  return new TheOddsApi({
    apiKey: env.ODDS_API_KEY,
    regions: env.ODDS_API_REGIONS.split(","),
    markets: env.ODDS_API_MARKETS.split(","),
  });
}
