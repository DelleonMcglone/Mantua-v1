/**
 * The home-page chat's side of the untrusted-data boundary (A-034).
 *
 * The Sports Agent (`agent-chat.ts`) passes every third-party tool result
 * through `boundaryForTool` before the model reads it. The home-page chat
 * (`research-chat.ts`) sent its results as raw JSON. Two of its tools carry
 * text written on other platforms (Polymarket titles and slugs, Kalshi
 * tickers and labels): the comparison and the prediction-market prices.
 * Those now cross the same envelope here, so a market title that reads
 * like an instruction is bounded, cleaned and flagged, not obeyed.
 *
 * Only those two: the envelope caps arrays at 60 items, and the home-page
 * chat's own sports reads (a play-by-play log is longer than that) come
 * from Mantua's database and are left as they were.
 *
 * Pure: no database, no network.
 */
import { wrapExternalResult } from "./agent/untrusted.ts";

/** Home-page chat tools whose results hold other platforms' text. */
export const ANALYST_UNTRUSTED_TOOLS: ReadonlySet<string> = new Set([
  "mantua_compare_platforms",
  "mantua_prediction_market_prices",
]);

/** What the model is given for one of the home-page chat's tool results. */
export function analystToolResultContent(tool: string, data: unknown): string {
  return JSON.stringify(ANALYST_UNTRUSTED_TOOLS.has(tool) ? wrapExternalResult(tool, data) : data);
}
