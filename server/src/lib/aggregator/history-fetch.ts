/**
 * Market aggregator — the two public history reads, free and unauthenticated:
 *
 *  - Polymarket: the game's event by slug (Gamma) gives the moneyline
 *    market's two outcome tokens, away then home; its data API's
 *    `prices-history` gives one token's price over time.
 *  - Kalshi: hourly candlesticks of the team's own market
 *    (`<event ticker>-<team abbreviation>`).
 *
 * Both throw on a network or HTTP failure so the caller can say
 * "unavailable" instead of guessing. The bodies go to `series.ts` to be
 * normalised.
 */
import { KALSHI_API } from "../sports/kalshi.ts";
import { GAMMA_EVENTS_URL } from "../sports/polymarket.ts";
import type { Side } from "./types.ts";

/** Polymarket's price history. The CLOB's `/prices-history` was retired
 *  (410 "CLOB price history has been retired", seen 2026-12-15); this is
 *  the API it names in its place, by outcome token, in hourly buckets. */
export const POLYMARKET_HISTORY_URL = "https://data-api.polymarket.com/v2/prices-history";
const FETCH_TIMEOUT_MS = 12_000;
const SLUG_RE = /^[a-z0-9-]{3,80}$/;
const TOKEN_RE = /^\d{6,90}$/;
const TICKER_RE = /^[A-Z0-9-]{3,64}$/;
const ABBR_RE = /^[A-Z]{2,4}$/;
/** How far back Kalshi candles are asked for (a game market read on 2026-12-07 had opened 13 days before kickoff). */
export const KALSHI_LOOKBACK_DAYS = 30;

type Json = Record<string, unknown>;
export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

async function getJson(fetchImpl: FetchLike, url: string, what: string): Promise<unknown> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${what} responded ${String(res.status)}`);
  return await res.json();
}

/** The side's outcome token of a Gamma event's moneyline market, or null. */
export function polymarketTokenFor(events: unknown, side: Side): string | null {
  const event = Array.isArray(events) ? (events[0] as Json | undefined) : undefined;
  const markets = Array.isArray(event?.["markets"]) ? (event["markets"] as Json[]) : [];
  const ml = markets.find((m) => m["sportsMarketType"] === "moneyline");
  const raw = ml?.["clobTokenIds"];
  let ids: unknown = raw;
  if (typeof raw === "string") {
    try {
      ids = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!Array.isArray(ids) || ids.length !== 2) return null;
  // Polymarket lists the away side first (polymarket.ts).
  const token: unknown = ids[side === "away" ? 0 : 1];
  return typeof token === "string" && TOKEN_RE.test(token) ? token : null;
}

/** The raw `prices-history` body of one side of a Polymarket game. */
export async function fetchPolymarketHistory(
  slug: string,
  side: Side,
  fetchImpl: FetchLike = fetch,
): Promise<unknown> {
  if (!SLUG_RE.test(slug)) throw new Error("Polymarket market id is not a slug");
  const events = await getJson(
    fetchImpl,
    `${GAMMA_EVENTS_URL}?slug=${encodeURIComponent(slug)}`,
    "Polymarket Gamma API",
  );
  const token = polymarketTokenFor(events, side);
  if (!token) throw new Error("Polymarket returned no outcome token for this side");
  return getJson(
    fetchImpl,
    `${POLYMARKET_HISTORY_URL}?token_id=${token}&interval=max&bucket_seconds=3600`,
    "Polymarket price history",
  );
}

/** The raw candlesticks body of one team's Kalshi game market. */
export async function fetchKalshiCandles(
  eventTicker: string,
  teamAbbr: string,
  nowMs: number,
  fetchImpl: FetchLike = fetch,
): Promise<unknown> {
  if (!TICKER_RE.test(eventTicker) || !ABBR_RE.test(teamAbbr)) {
    throw new Error("Kalshi market id is not a ticker");
  }
  const series = eventTicker.split("-")[0] ?? "";
  const end = Math.floor(nowMs / 1000);
  const start = end - KALSHI_LOOKBACK_DAYS * 86_400;
  return getJson(
    fetchImpl,
    `${KALSHI_API}/series/${series}/markets/${eventTicker}-${teamAbbr}/candlesticks?start_ts=${String(start)}&end_ts=${String(end)}&period_interval=60`,
    "Kalshi candlesticks",
  );
}

/** D-183 — the raw `prices-history` body of one Polymarket outcome token
 *  (off the NFL each side's token is known from the listing). */
export async function fetchPolymarketTokenHistory(
  token: string,
  fetchImpl: FetchLike = fetch,
): Promise<unknown> {
  if (!TOKEN_RE.test(token)) throw new Error("Polymarket token id is not a token");
  return getJson(
    fetchImpl,
    `${POLYMARKET_HISTORY_URL}?token_id=${token}&interval=max&bucket_seconds=3600`,
    "Polymarket price history",
  );
}

/** D-183 — the raw candlesticks body of one Kalshi market by its full ticker
 *  ("KXEPLGAME-26DEC29EVEMCI-TIE"); its series is the ticker's first part. */
export async function fetchKalshiMarketCandles(
  marketTicker: string,
  nowMs: number,
  fetchImpl: FetchLike = fetch,
): Promise<unknown> {
  if (!TICKER_RE.test(marketTicker)) throw new Error("Kalshi market id is not a ticker");
  const series = marketTicker.split("-")[0] ?? "";
  const end = Math.floor(nowMs / 1000);
  const start = end - KALSHI_LOOKBACK_DAYS * 86_400;
  return getJson(
    fetchImpl,
    `${KALSHI_API}/series/${series}/markets/${marketTicker}/candlesticks?start_ts=${String(start)}&end_ts=${String(end)}&period_interval=60`,
    "Kalshi candlesticks",
  );
}
