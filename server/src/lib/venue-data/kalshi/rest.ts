/**
 * Venue-gap recorder — Kalshi's REST side and adapter: discovery from
 * `GET /markets` and books from `GET /markets/{ticker}/orderbook`, both
 * public market-data endpoints that need no key. REST only: Kalshi's
 * websocket needs a member key even for public channels
 * (`docs/venues/kalshi.md`), so the runner polls instead.
 *
 * Read-only by construction, like every adapter. And gated: `kalshiAdapter`
 * takes a `KalshiPermit`, which only `gate.ts` issues once the owner's
 * switch is on AND Kalshi's written authorization is recorded.
 */

import type { VenueAdapter, VenueCapabilities } from "../adapter.ts";
import { requestJson, type HttpDeps } from "../http.ts";
import type { MatchGame } from "../../odds/game-match.ts";
import type { BookSnapshot, VenueContract } from "../model.ts";
import type { KalshiPermit } from "./gate.ts";
import { GAME_SERIES, kalshiBook, kalshiContracts } from "./parse.ts";

/** Kalshi's recommended public host (`docs/venues/kalshi.md`). */
export const KALSHI_REST = "https://external-api.kalshi.com/trade-api/v2";

/** The last-modified date of Kalshi's Developer Agreement v1.1 PDF. */
export const KALSHI_TERMS_EFFECTIVE_DATE = "2023-11-09";

/** Levels read per side: walking 10 contracts never needs more. */
export const BOOK_DEPTH = 20;
/** Book reads in flight at once: well inside the unauthenticated limits. */
export const BOOK_CONCURRENCY = 4;
/** How far back settled markets are listed, so a settlement after a run's handover is still seen. */
export const SETTLED_LOOKBACK_MS = 24 * 3_600_000;
const PAGE = 1000;
const MAX_PAGES = 5;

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

type Json = Record<string, unknown>;

async function listMarkets(http: HttpDeps, query: string): Promise<Json[]> {
  const out: Json[] = [];
  let cursor = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${KALSHI_REST}/markets?series_ticker=${GAME_SERIES}&limit=${String(PAGE)}&${query}${
      cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""
    }`;
    const body = (await requestJson(http, url)) as Json;
    const markets = Array.isArray(body["markets"]) ? (body["markets"] as Json[]) : [];
    out.push(...markets);
    cursor = typeof body["cursor"] === "string" ? body["cursor"] : "";
    if (cursor === "") break;
  }
  return out;
}

async function pool<T, R>(xs: readonly T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(xs.length);
  let next = 0;
  const worker = async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await fn(xs[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, worker));
  return out;
}

export interface KalshiDeps {
  http: HttpDeps;
  now: () => number;
  /** Mantua's schedule (the sink's `games`): Kalshi carries no kickoff. */
  games: (window: { from: number; to: number }) => Promise<MatchGame[]>;
}

/**
 * Build the Kalshi adapter.
 * @param permit proof that the owner's switch is on and Kalshi's written authorization is recorded
 * @param d transport, clock and schedule
 * @returns the adapter (REST only)
 */
export function kalshiAdapter(permit: KalshiPermit, d: KalshiDeps): VenueAdapter {
  // The permit is the parameter's only job: no permit, no adapter.
  void permit;
  const ticks = new Map<string, number | null>();
  return {
    venue: "kalshi",
    capabilities: KALSHI_CAPABILITIES,
    async discover(window): Promise<VenueContract[]> {
      const now = d.now();
      const since = Math.floor((now - SETTLED_LOOKBACK_MS) / 1000);
      const [open, settled] = await Promise.all([
        listMarkets(d.http, "status=open"),
        listMarkets(d.http, `min_settled_ts=${String(since)}`),
      ]);
      const games = await d.games({
        from: Math.min(window.from, now - SETTLED_LOOKBACK_MS) - 86_400_000,
        to: window.to + 86_400_000,
      });
      // One market per ticker: a market can sit in both lists, or twice in a
      // paged listing (Kalshi's docs say to deduplicate). The settled copy wins.
      const byTicker = new Map<string, Json>();
      for (const m of [...open, ...settled]) {
        if (typeof m["ticker"] === "string") byTicker.set(m["ticker"], m);
      }
      const contracts = kalshiContracts([...byTicker.values()], games);
      // Open markets inside the window; settled ones whatever their kickoff,
      // so a result is recorded even when its game left the window.
      const kept = contracts.filter(
        (c) =>
          c.status === "settled" ||
          c.status === "closed" ||
          (c.startsAt !== null && c.startsAt >= window.from && c.startsAt <= window.to),
      );
      for (const c of kept) ticks.set(c.contractId, c.tickSize);
      return kept;
    },
    async snapshot(ids): Promise<BookSnapshot[]> {
      const books = await pool(ids, BOOK_CONCURRENCY, async (id) => {
        const readAt = d.now();
        const body = await requestJson(
          d.http,
          `${KALSHI_REST}/markets/${encodeURIComponent(id)}/orderbook?depth=${String(BOOK_DEPTH)}`,
          { retries: 1 },
        ).catch(() => null);
        return body === null ? null : kalshiBook(id, body, readAt, ticks.get(id) ?? null);
      });
      const ok = books.filter((b): b is BookSnapshot => b !== null);
      if (ids.length > 0 && ok.length === 0) throw new Error("no Kalshi book could be read");
      return ok;
    },
  };
}
