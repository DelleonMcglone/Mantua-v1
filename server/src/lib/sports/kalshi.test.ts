import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildKalshiGames, fetchKalshiNflGames, parseEventTicker } from "./kalshi.ts";

/** Trimmed from the live trade API for TB @ CHI, 2026-11-08. */
const market = (over: Record<string, unknown>): Record<string, unknown> => ({
  status: "active",
  updated_time: "2026-11-02T02:05:00.921506Z",
  volume_fp: "100.00",
  open_interest_fp: "50.00",
  ...over,
});

export const KALSHI_MARKETS = [
  market({
    ticker: "KXNFLGAME-26NOV08TBCHI-TB",
    event_ticker: "KXNFLGAME-26NOV08TBCHI",
    yes_sub_title: "Tampa Bay",
    yes_bid_dollars: "0.2800",
    yes_ask_dollars: "0.2900",
    last_price_dollars: "0.2900",
    volume_fp: "460040.93",
  }),
  market({
    ticker: "KXNFLGAME-26NOV08TBCHI-CHI",
    event_ticker: "KXNFLGAME-26NOV08TBCHI",
    yes_sub_title: "Chicago",
    yes_bid_dollars: "0.7100",
    yes_ask_dollars: "0.7200",
    last_price_dollars: "0.7100",
    volume_fp: "300000.00",
    updated_time: "2026-11-03T02:05:00.921506Z",
  }),
  market({
    ticker: "KXNFLSPREAD-26NOV08TBCHI-CHI4",
    event_ticker: "KXNFLSPREAD-26NOV08TBCHI",
    floor_strike: 3.5,
    yes_bid_dollars: "0.5800",
    yes_ask_dollars: "0.5900",
  }),
  market({
    ticker: "KXNFLSPREAD-26NOV08TBCHI-CHI8",
    event_ticker: "KXNFLSPREAD-26NOV08TBCHI",
    floor_strike: 7.5,
    yes_bid_dollars: "0.3000",
    yes_ask_dollars: "0.3200",
  }),
  market({
    ticker: "KXNFLSPREAD-26NOV08TBCHI-TB4",
    event_ticker: "KXNFLSPREAD-26NOV08TBCHI",
    floor_strike: 3.5,
    yes_bid_dollars: "0.1500",
    yes_ask_dollars: "0.1700",
  }),
  market({
    ticker: "KXNFLTOTAL-26NOV08TBCHI-45",
    event_ticker: "KXNFLTOTAL-26NOV08TBCHI",
    floor_strike: 44.5,
    yes_bid_dollars: "0.6000",
    yes_ask_dollars: "0.6100",
  }),
  market({
    ticker: "KXNFLTOTAL-26NOV08TBCHI-48",
    event_ticker: "KXNFLTOTAL-26NOV08TBCHI",
    floor_strike: 47.5,
    yes_bid_dollars: "0.4800",
    yes_ask_dollars: "0.5000",
  }),
  // A far-out game with no quotes yet: skipped.
  market({
    ticker: "KXNFLGAME-26NOV16LACBAL-LAC",
    event_ticker: "KXNFLGAME-26NOV16LACBAL",
    yes_bid_dollars: null,
    yes_ask_dollars: null,
    last_price_dollars: null,
  }),
  market({
    ticker: "KXNFLGAME-26NOV16LACBAL-BAL",
    event_ticker: "KXNFLGAME-26NOV16LACBAL",
    yes_bid_dollars: null,
    yes_ask_dollars: null,
    last_price_dollars: null,
  }),
];

describe("Kalshi parsing (Task 112)", () => {
  it("reads the Eastern date and the team run from an event ticker", () => {
    assert.deepEqual(parseEventTicker("KXNFLGAME-26NOV08TBCHI"), {
      series: "KXNFLGAME",
      dateEastern: "2026-11-08",
      teams: "TBCHI",
    });
    assert.deepEqual(parseEventTicker("KXNFLSPREAD-26NOV16LACBAL"), {
      series: "KXNFLSPREAD",
      dateEastern: "2026-11-16",
      teams: "LACBAL",
    });
    assert.equal(parseEventTicker("KXNFLGAME-26XXX08TBCHI"), null);
    assert.equal(parseEventTicker("nope"), null);
  });

  it("groups winner, spread and total markets into one game, away then home, mids in bps", () => {
    const games = buildKalshiGames(KALSHI_MARKETS);
    assert.equal(games.length, 1, "the unquoted game is skipped");
    const g = games[0];
    assert.ok(g);
    assert.equal(g.venue, "kalshi");
    assert.equal(g.gameDateEastern, "2026-11-08");
    assert.equal(g.gameStartUtc, null);
    assert.equal(g.awayLabel, "TB");
    assert.equal(g.homeLabel, "CHI");
    assert.equal(g.homeBps, 7150);
    assert.equal(g.awayBps, 2850);
    assert.equal(g.homeBidBps, 7100);
    assert.equal(g.homeAskBps, 7200);
    // The away team's own market and book, read from its own fields.
    assert.equal(g.awayBidBps, 2800);
    assert.equal(g.awayAskBps, 2900);
    assert.equal(g.bookSide, "both");
    assert.equal(g.volumeUsd, 760040.93);
    assert.equal(g.updatedAt, "2026-11-03T02:05:00.921506Z");
    assert.equal(g.live, false);
    // Spread nearest even money: Chicago by over 3.5 at 58.5¢ beats 31¢ and 16¢.
    assert.deepEqual(g.spread, { team: "CHI", line: 3.5, coverBps: 5850 });
    // Total nearest even money: over 47.5 at 49¢ beats over 44.5 at 60.5¢.
    assert.deepEqual(g.total, { line: 47.5, overBps: 4900 });
    assert.equal(g.url, "https://kalshi.com/markets/kxnflgame");
  });

  it("a placeholder book (1¢–98¢) with no trades is not a quote", () => {
    const games = buildKalshiGames([
      market({
        ticker: "KXNFLTOTAL-26NOV08TBCHI-77",
        event_ticker: "KXNFLTOTAL-26NOV08TBCHI",
        floor_strike: 76.5,
        yes_bid_dollars: "0.0100",
        yes_ask_dollars: "0.9800",
        last_price_dollars: null,
        volume_fp: "0.00",
      }),
      ...KALSHI_MARKETS.slice(0, 2),
    ]);
    assert.equal(games[0]?.total, null);
  });

  it("falls back to the last price when the book is one-sided", () => {
    const games = buildKalshiGames([
      market({
        ticker: "KXNFLGAME-26NOV08TBCHI-TB",
        event_ticker: "KXNFLGAME-26NOV08TBCHI",
        yes_bid_dollars: "0.2800",
        yes_ask_dollars: null,
        last_price_dollars: "0.3000",
      }),
      market({
        ticker: "KXNFLGAME-26NOV08TBCHI-CHI",
        event_ticker: "KXNFLGAME-26NOV08TBCHI",
        yes_bid_dollars: null,
        yes_ask_dollars: null,
        last_price_dollars: "0.7000",
      }),
    ]);
    assert.equal(games[0]?.awayBps, 3000);
    assert.equal(games[0]?.homeBps, 7000);
    assert.equal(games[0]?.homeBidBps, null);
  });

  it("fetches the three series, follows the cursor, and throws on an HTTP failure", async () => {
    const calls: string[] = [];
    const fetchImpl = (url: string): Promise<Response> => {
      calls.push(url);
      const u = new URL(url);
      const series = u.searchParams.get("series_ticker");
      const cursor = u.searchParams.get("cursor");
      const body =
        series === "KXNFLGAME" && !cursor
          ? { markets: Array.from({ length: 1000 }, () => KALSHI_MARKETS[7]), cursor: "next" }
          : { markets: KALSHI_MARKETS.filter((m) => String(m["ticker"]).startsWith(series ?? "")) };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    };
    const games = await fetchKalshiNflGames(fetchImpl);
    assert.equal(calls.length, 4, "game series paged once; spread and total once each");
    assert.equal(games.length, 1);
    await assert.rejects(
      fetchKalshiNflGames(() => Promise.resolve(new Response("", { status: 429 }))),
      /429/,
    );
  });
});
