/**
 * Venue-gap recorder — test-only Kalshi fixtures and a fake transport.
 * CONSTRUCTED from Kalshi's API reference (OpenAPI 3.39.0, read
 * 2026-12-07), not captured: Mantua stores no Kalshi response (D-164).
 * Never imported by production code.
 */

import type { HttpDeps } from "../http.ts";
import type { MatchGame } from "../../odds/game-match.ts";

/** Chicago at Miami, Sunday 13 December 2026, 1:00 pm Eastern. */
export const KICK_CHI_MIA = Date.parse("2026-12-13T18:00:00Z");
/** Jacksonville at Denver, Monday night: 8:15 pm Eastern on 14 December is 01:15Z on the 15th. */
export const KICK_JAX_DEN = Date.parse("2026-12-15T01:15:00Z");

export const SCHEDULE: MatchGame[] = [
  {
    gameId: "2026_15_CHI_MIA",
    homeTeamKey: "nfl:MIA",
    awayTeamKey: "nfl:CHI",
    kickoffMs: KICK_CHI_MIA,
  },
  {
    gameId: "2026_15_JAC_DEN",
    homeTeamKey: "nfl:DEN",
    awayTeamKey: "nfl:JAC",
    kickoffMs: KICK_JAX_DEN,
  },
];

type Json = Record<string, unknown>;

/**
 * One constructed `KXNFLGAME` market.
 * @param event the event ticker
 * @param team the team suffix
 * @param name the yes_sub_title
 * @param over fields to override
 */
export function market(event: string, team: string, name: string, over: Json = {}): Json {
  return {
    ticker: `${event}-${team}`,
    event_ticker: event,
    market_type: "binary",
    yes_sub_title: name,
    no_sub_title: name,
    status: "active",
    result: "",
    yes_bid_dollars: "0.4400",
    yes_ask_dollars: "0.4600",
    last_price_dollars: "0.4500",
    volume_fp: "1200.00",
    open_interest_fp: "800.00",
    updated_time: "2026-12-12T15:00:00Z",
    latest_expiration_time: "2026-12-27T18:00:00Z",
    rules_primary: `If ${name} wins the game, then the market resolves to Yes.`,
    rules_secondary: "Overtime counts. If the game ends in a tie, the market resolves to $0.50.",
    price_ranges: [{ start: "0.0000", end: "1.0000", step: "0.0100" }],
    ...over,
  };
}

export const CHI_MIA = "KXNFLGAME-26DEC13CHIMIA";
export const JAX_DEN = "KXNFLGAME-26DEC14JAXDEN";

export const OPEN_MARKETS: Json[] = [
  market(CHI_MIA, "CHI", "Chicago"),
  market(CHI_MIA, "MIA", "Miami"),
  market(JAX_DEN, "JAX", "Jacksonville"),
  market(JAX_DEN, "DEN", "Denver"),
  // Not on Mantua's schedule: left out.
  market("KXNFLGAME-26DEC13NYGWAS", "NYG", "New York G"),
  market("KXNFLGAME-26DEC13NYGWAS", "WAS", "Washington"),
];

/** A book body as `GET /markets/{ticker}/orderbook` returns it. */
export function bookBody(yes: [string, string][], no: [string, string][]): Json {
  return { orderbook_fp: { yes_dollars: yes, no_dollars: no } };
}

/**
 * A fake transport: answers by URL prefix, records every URL asked.
 * @param routes path-and-query prefix (after the host) → JSON body, or a status to fail with
 */
export function fakeHttp(routes: Record<string, unknown>) {
  const asked: string[] = [];
  const http: HttpDeps = {
    userAgent: "test",
    sleep: () => Promise.resolve(),
    fetch: (url) => {
      asked.push(url);
      const path = url.replace(/^https:\/\/[^/]+\/trade-api\/v2/, "");
      const hits = Object.keys(routes)
        .filter((k) => path.startsWith(k))
        .sort((a, b) => b.length - a.length);
      const body: unknown = hits.length > 0 ? routes[hits[0]] : 404;
      if (typeof body === "number") {
        return Promise.resolve(new Response("{}", { status: body }));
      }
      return Promise.resolve(Response.json(body));
    },
  };
  return { http, asked };
}
