/**
 * Task 100 (D-139, D-140) — the Polymarket Gamma read client and the quote
 * parser. One documented public endpoint, `GET /events?slug=…`, no key, a
 * named User-Agent (D-139 condition 1), the shared retry / breaker /
 * timeout of `ResilientJson`, and no caching across ticks (a quote is a
 * point-in-time observation). Never an order, never a wallet.
 *
 * Gamma returns list-valued fields (`outcomes`, `outcomePrices`,
 * `clobTokenIds`) as JSON *strings*; `parseList` accepts either form so a
 * change on the venue's side degrades to "no quote", never to a wrong one.
 */

import { ResilientJson } from "../sports/resilience.ts";
import type { ProviderTeam } from "../sports/provider.ts";
import { homeOutcomeIndex, selectMoneylineMarket } from "./polymarket-match.ts";

export const GAMMA_HOST = "https://gamma-api.polymarket.com";
export const MANTUA_USER_AGENT =
  "Mantua/1.0 (+https://mantua.ai; internal evaluation ledger; hello@mantua.ai)";

export interface VenueQuote {
  conditionId: string;
  homeIndex: number;
  homePriceBps: number;
  awayPriceBps: number;
  homeTokenId: string | null;
  quoteType: "outcome_price";
  /** What the venue posted, kept verbatim for the row's provenance. */
  raw: {
    outcomes: string[];
    outcomePrices: string[];
    bestBid: number | null;
    bestAsk: number | null;
  };
}

function parseList(v: unknown): string[] {
  let list: unknown = v;
  if (typeof v === "string") {
    try {
      list = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(list) ? list.map(String) : [];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function priceBps(s: string | undefined): number | null {
  const p = Number(s);
  if (s === undefined || !Number.isFinite(p) || p < 0 || p > 1) return null;
  return Math.round(p * 10_000);
}

/** The game-winner quote inside a Gamma event, or null when unusable. */
export function quoteFromEvent(
  event: unknown,
  home: ProviderTeam,
  away: ProviderTeam,
): VenueQuote | null {
  const rawMarkets = (event as { markets?: unknown } | null)?.markets;
  if (!Array.isArray(rawMarkets)) return null;
  const markets = rawMarkets.map((m) => {
    const r = m as Record<string, unknown>;
    return {
      conditionId: typeof r["conditionId"] === "string" ? r["conditionId"] : "",
      outcomes: parseList(r["outcomes"]),
      outcomePrices: parseList(r["outcomePrices"]),
      clobTokenIds: parseList(r["clobTokenIds"]),
      sportsMarketType:
        typeof r["sportsMarketType"] === "string" ? r["sportsMarketType"] : undefined,
      bestBid: num(r["bestBid"]),
      bestAsk: num(r["bestAsk"]),
    };
  });
  const m = selectMoneylineMarket(markets, home, away);
  if (m === null || m.conditionId === "") return null;
  const homeIndex = homeOutcomeIndex(m.outcomes, home, away);
  if (homeIndex === null) return null;
  const homePriceBps = priceBps(m.outcomePrices[homeIndex]);
  const awayPriceBps = priceBps(m.outcomePrices[1 - homeIndex]);
  if (homePriceBps === null || awayPriceBps === null) return null;
  return {
    conditionId: m.conditionId,
    homeIndex,
    homePriceBps,
    awayPriceBps,
    homeTokenId: m.clobTokenIds[homeIndex] ?? null,
    quoteType: "outcome_price",
    raw: {
      outcomes: m.outcomes,
      outcomePrices: m.outcomePrices,
      bestBid: m.bestBid,
      bestAsk: m.bestAsk,
    },
  };
}

export interface VenueEventSource {
  /** The venue's event for a slug, or null when the venue has none. */
  eventBySlug(slug: string): Promise<unknown>;
}

export class PolymarketGamma implements VenueEventSource {
  private readonly http: ResilientJson;

  constructor(fetchImpl: typeof fetch = fetch) {
    const withAgent: typeof fetch = (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("user-agent", MANTUA_USER_AGENT);
      headers.set("accept", "application/json");
      return fetchImpl(input, { ...init, headers });
    };
    this.http = new ResilientJson([GAMMA_HOST], withAgent);
  }

  async eventBySlug(slug: string): Promise<unknown> {
    const path = `/events?slug=${encodeURIComponent(slug)}`;
    const res = await this.http.get<unknown>(`gamma:${slug}`, path, 0);
    // A stale value served through the breaker is not an observation.
    if (res.delayed || !Array.isArray(res.value)) return null;
    return res.value[0] ?? null;
  }
}
