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
 * SEC-013 (2026-12-15) widened this to every home-chat tool: see
 * `analystToolResultContent`. `ANALYST_UNTRUSTED_TOOLS` still names the two
 * that keep the envelope's original, tighter limits.
 *
 * Pure: no database, no network.
 */
import {
  DEFAULT_LIMITS,
  INTERNAL_RESULT_TOOLS,
  PRESERVING_LIMITS,
  wrapExternalResult,
} from "./agent/untrusted.ts";

/** Home-page chat tools whose results hold other platforms' text. */
export const ANALYST_UNTRUSTED_TOOLS: ReadonlySet<string> = new Set([
  "mantua_compare_platforms",
  "mantua_prediction_market_prices",
]);

/**
 * What the model is given for one of the home-page chat's tool results.
 * SEC-013 — every result crosses the same default-wrap envelope as the
 * Sports Agent (only `INTERNAL_RESULT_TOOLS` pass raw): the home chat's schedule, standings,
 * analysis and play-by-play reads hold text a sports feed wrote, even when
 * it was stored in Mantua's database first. Those reads get size-preserving
 * limits, so a long play-by-play log is sanitized and flagged, not cut.
 */
export function analystToolResultContent(tool: string, data: unknown): string {
  if (INTERNAL_RESULT_TOOLS.has(tool)) return JSON.stringify(data);
  return JSON.stringify(
    wrapExternalResult(
      tool,
      data,
      ANALYST_UNTRUSTED_TOOLS.has(tool) ? DEFAULT_LIMITS : PRESERVING_LIMITS,
    ),
  );
}
