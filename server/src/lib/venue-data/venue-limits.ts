/**
 * What each venue's data feed can do, apart from the clients that read it, so
 * that code over the stored data (`read.ts`) loads no client.
 */

import type { VenueCapabilities } from "./adapter.ts";

/**
 * Polymarket's capabilities. Staleness: the runner refreshes every book by
 * REST every 60 s, so a book unconfirmed for 120 s (two missed refreshes
 * and no stream message) is stale.
 */
export const POLYMARKET_CAPABILITIES: VenueCapabilities = {
  sequence: "hash",
  hasStream: true,
  priceUnit: "usd_per_share",
  stalenessMs: 120_000,
  maxBatch: 100,
};

/**
 * Kalshi's capabilities. The recorder polls each book every 10 s
 * (`recorder.ts`), so a book unconfirmed for 30 s (three missed polls) is
 * stale; the venue-gap test only counts books under 60 s old.
 */
export const KALSHI_CAPABILITIES: VenueCapabilities = {
  sequence: "hash",
  hasStream: false,
  priceUnit: "usd_per_share",
  stalenessMs: 30_000,
  maxBatch: 50,
};
