/**
 * Task 012 (D-164) — the Polymarket venue adapter: REST discovery and
 * books (`rest.ts`) plus the public market-channel stream (`stream.ts`),
 * behind the one `VenueAdapter` interface. Read-only: documented public
 * endpoints, no key, no wallet, an honest User-Agent (D-139 condition 1).
 */

import type { VenueAdapter } from "../adapter.ts";
import type { HttpDeps } from "../http.ts";
import { polymarketRest } from "./rest.ts";
import { POLYMARKET_CAPABILITIES } from "../venue-limits.ts";
import { polymarketStream, type StreamDeps } from "./stream.ts";

/**
 * Build the adapter.
 * @param http the REST transport
 * @param stream the websocket dependencies
 * @returns the Polymarket adapter
 */
export function polymarketAdapter(http: HttpDeps, stream: StreamDeps): VenueAdapter {
  const rest = polymarketRest(http, () => stream.now());
  return {
    venue: "polymarket",
    capabilities: POLYMARKET_CAPABILITIES,
    discover: (window) => rest.discover(window),
    snapshot: (ids) => rest.snapshot(ids),
    stream: (ids, onEvent, onNotice) => polymarketStream(stream, ids, onEvent, onNotice),
  };
}
