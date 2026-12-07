import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EventRow, MarketPriceRow, MarketRow } from "../sports/agent-sports-tools.ts";
import type { VenueGame, VenueSet } from "../sports/prediction-markets.ts";
import {
  aggregateHistory,
  aggregateMarkets,
  clampStake,
  sideBook,
  type AggregatorDeps,
} from "./aggregate.ts";
import { polymarketTokenFor, fetchKalshiCandles, fetchPolymarketHistory } from "./history-fetch.ts";
import { comparePlatforms } from "./tool.ts";
import type { PlatformMarket } from "./types.ts";

const NOW = new Date("2026-12-07T18:00:00Z");

const EVENT: EventRow = {
  id: "ev-1",
  leagueId: "lg-nfl",
  providerEventId: "401",
  homeTeam: "Chicago Bears",
  awayTeam: "Jacksonville Jaguars",
  homeTeamKey: "nfl:CHI",
  awayTeamKey: "nfl:JAC",
  homeTeamId: null,
  awayTeamId: null,
  startsAt: new Date("2026-12-13T18:00:00Z"),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
  homeWinProbabilityBps: 6080,
};

const MARKETS: MarketRow[] = [0, 1].map((outcomeIndex) => ({
  marketId: `0xm${String(outcomeIndex)}`,
  eventId: "ev-1",
  marketType: "moneyline",
  outcomeIndex,
  state: "open",
  poolId: "0xpool",
  openingProbability: null,
}));

const PRICES: Record<string, MarketPriceRow[]> = {
  "0xm0": [
    {
      impliedProbability: "0.61",
      source: "pool",
      liquidityRaw: "5000000000",
      capturedAt: new Date("2026-12-07T17:55:00Z"),
    },
    {
      impliedProbability: "0.6",
      source: "pool",
      liquidityRaw: null,
      capturedAt: new Date("2026-12-07T16:55:00Z"),
    },
  ],
  "0xm1": [
    {
      impliedProbability: "0.39",
      source: "pool",
      liquidityRaw: "5000000000",
      capturedAt: new Date("2026-12-07T17:55:00Z"),
    },
  ],
};

const POLY: VenueGame = {
  venue: "polymarket",
  id: "nfl-jax-chi-2026-12-13",
  title: "Jaguars vs. Bears",
  url: "https://polymarket.com/event/nfl-jax-chi-2026-12-13",
  gameStartUtc: "2026-12-13T18:00:00.000Z",
  gameDateEastern: null,
  awayLabel: "Jaguars",
  homeLabel: "Bears",
  homeBps: 6050,
  awayBps: 3950,
  homeBidBps: 6000,
  homeAskBps: 6100,
  liquidityUsd: 45_000,
  volumeUsd: 120_000,
  updatedAt: "2026-12-07T17:59:00Z",
  live: false,
  acceptingOrders: true,
  spread: null,
  total: null,
};

const KALSHI: VenueGame = {
  venue: "kalshi",
  id: "KXNFLGAME-26DEC13JACCHI",
  title: "JAC at CHI (2026-12-13)",
  url: "https://kalshi.com/markets/kxnflgame",
  gameStartUtc: null,
  gameDateEastern: "2026-12-13",
  awayLabel: "JAC",
  homeLabel: "CHI",
  homeBps: 6150,
  awayBps: 3850,
  homeBidBps: 6100,
  homeAskBps: 6200,
  liquidityUsd: null,
  volumeUsd: 80_000,
  updatedAt: "2026-12-07T17:58:00Z",
  live: false,
  acceptingOrders: true,
  spread: null,
  total: null,
};

function deps(over: Partial<AggregatorDeps> = {}, venues?: Partial<VenueSet>): AggregatorDeps {
  const set: VenueSet = { polymarket: [POLY], kalshi: [KALSHI], notes: {}, ...venues };
  return {
    dbx: {
      listLeagues: () => Promise.resolve([{ id: "lg-nfl", slug: "nfl", name: "NFL" }] as never),
      listEventsForLeague: () => Promise.resolve([EVENT]),
      getEventByProviderEventId: (id) => Promise.resolve(id === "401" ? EVENT : null),
      listMarketsForEvent: () => Promise.resolve(MARKETS),
      listMarketPrices: (id) => Promise.resolve(PRICES[id] ?? []),
      listMarketFillsSince: () =>
        Promise.resolve([
          { direction: "buy", tokensRaw: "100000000", usdcRaw: "61000000", createdAt: NOW },
        ]),
    },
    readVenues: () => Promise.resolve(set),
    mantuaQuote: () =>
      Promise.resolve({ amountOutRaw: "162000000", feeUsdcRaw: "95000", ratePips: 4000 }),
    polymarketHistory: () =>
      Promise.resolve({
        history: [
          { t: 1796072431, p: 0.6 },
          { t: 1796076025, p: 0.605 },
        ],
      }),
    kalshiCandles: () =>
      Promise.resolve({
        candlesticks: [{ end_period_ts: 1796414400, price: { close_dollars: "0.6100" } }],
      }),
    appUrl: "https://mantua.ai/",
    ...over,
  };
}

type Ok = Extract<PlatformMarket, { status: "ok" }>;
const ok = (p: PlatformMarket | undefined): Ok => {
  assert.ok(p);
  assert.equal(p.status, "ok");
  return p;
};

void describe("one search, every platform", () => {
  void it("returns Mantua, Polymarket and Kalshi for the same team, each with price and fees", async () => {
    const r = await aggregateMarkets(deps(), { query: "Bears Jaguars" }, NOW);
    assert.equal(r.status, "ok");
    assert.equal(r.results.length, 1);
    const g = r.results[0];
    assert.equal(g.team, "Chicago Bears");
    assert.equal(g.opponent, "Jacksonville Jaguars");
    assert.equal(g.sideReason, "named in the search");
    assert.equal(g.phase, "pregame");
    assert.deepEqual(
      g.platforms.map((p) => [p.platform, p.status]),
      [
        ["mantua", "ok"],
        ["polymarket", "ok"],
        ["kalshi", "ok"],
      ],
    );
    const [m, p, k] = g.platforms.map(ok);
    assert.equal(m.priceBps, 6100);
    assert.equal(p.priceBps, 6050);
    assert.equal(k.priceBps, 6150);
    // Fees: each platform's own rule and the cost of the default $100.
    assert.match(m.fee.rule, /Pool fee/);
    assert.match(p.fee.rule, /5%/);
    assert.match(k.fee.rule, /7%/);
    assert.equal(r.stakeUsd, 100);
    assert.deepEqual(
      m.cost.available && [m.cost.feeUsd, m.cost.totalUsd, m.cost.effectivePrice],
      [0.095, 100, 0.6173],
    );
    // Polymarket at the 0.61 ask: 163.93 shares, fee 0.05 × 163.93 × 0.61 × 0.39.
    assert.deepEqual(p.cost.available && [p.cost.contracts, p.cost.priceBasis, p.cost.feeUsd], [
      163.93,
      "ask",
      1.94995,
    ]);
    // Kalshi at the 0.62 ask: 161 contracts, fee rounded up to the cent.
    assert.deepEqual(
      k.cost.available && [k.cost.contracts, k.cost.feeUsd, k.cost.totalUsd],
      [161, 2.66, 102.48],
    );
    // Spread, liquidity, volume, update, link.
    assert.equal(p.spreadBps, 100);
    assert.equal(k.spreadBps, 100);
    assert.equal(m.spreadBps, null);
    assert.equal(p.liquidityUsd, 45_000);
    assert.equal(k.liquidityUsd, null);
    assert.deepEqual(k.volume, { value: 80_000, unit: "contracts", window: "all time" });
    assert.deepEqual(m.volume, { value: 61, unit: "usd", window: "24h" });
    assert.equal(m.liquidityUsd, 7810.25, "2 × L × √p of the latest depth capture");
    assert.equal(m.updatedAt, "2026-12-07T17:55:00.000Z");
    assert.equal(m.url, "https://mantua.ai/?open=market&league=nfl&event=401&side=0");
    assert.equal(p.url, POLY.url);
    assert.equal(g.historyPath, "/api/markets/aggregate/history?providerEventId=401&side=home");
  });

  void it("the team named first sets the side on every platform", async () => {
    const r = await aggregateMarkets(deps(), { query: "Jaguars at Bears", stakeUsd: 50 }, NOW);
    assert.equal(r.status, "ok");
    const g = r.results[0];
    assert.equal(g.team, "Jacksonville Jaguars");
    const [m, p, k] = g.platforms.map(ok);
    assert.equal(m.priceBps, 3900);
    assert.equal(m.marketId, "0xm1");
    assert.equal(p.priceBps, 3950);
    assert.equal(k.priceBps, 3850);
    // The away book is the home book turned around.
    assert.deepEqual([p.bidBps, p.askBps], [3900, 4000]);
    assert.ok(p.notes.some((n) => n.includes("turned around")));
    assert.equal(r.stakeUsd, 50);
  });

  void it("a platform with no market says so; it is never left out", async () => {
    const r = await aggregateMarkets(deps({}, { kalshi: [] }), { query: "bears" }, NOW);
    assert.equal(r.status, "ok");
    const k = r.results[0].platforms[2];
    assert.equal(k.platform, "kalshi");
    assert.equal(k.status, "no_market");
    assert.equal(k.note, "No market found on Kalshi for this game.");
  });

  void it("a platform that could not be read is unavailable, with the reason, not a guess", async () => {
    const r = await aggregateMarkets(
      deps({}, { polymarket: null, notes: { polymarket: "Polymarket Gamma API responded 503" } }),
      { query: "bears" },
      NOW,
    );
    assert.equal(r.status, "ok");
    const p = r.results[0].platforms[1];
    assert.equal(p.status, "unavailable");
    assert.match(p.note, /responded 503.*unavailable, not estimated/);
  });

  void it("Mantua with no market, no price or no quote says which", async () => {
    const base = deps();
    const noMarket = await aggregateMarkets(
      deps({ dbx: { ...base.dbx, listMarketsForEvent: () => Promise.resolve([]) } }),
      { query: "bears" },
      NOW,
    );
    assert.equal(noMarket.status === "ok" && noMarket.results[0].platforms[0].status, "no_market");

    const noQuote = await aggregateMarkets(
      deps({
        dbx: { ...base.dbx, listMarketPrices: () => Promise.resolve([]) },
        mantuaQuote: () => Promise.reject(new Error("rpc down 0xdeadbeef")),
      }),
      { query: "bears" },
      NOW,
    );
    assert.equal(noQuote.status, "ok");
    const m = ok(noQuote.results[0].platforms[0]);
    assert.equal(m.priceBps, null);
    assert.equal(m.liquidityUsd, null);
    assert.deepEqual(m.cost, {
      available: false,
      reason: "Mantua's pool could not quote this stake just now",
    });
  });

  void it("no game named, or a league not covered, is no_match", async () => {
    const none = await aggregateMarkets(deps(), { query: "who wins" }, NOW);
    assert.equal(none.status, "no_match");
    const nba = await aggregateMarkets(deps(), { query: "bears", league: "nba" }, NOW);
    assert.equal(nba.status, "no_match");
    assert.match(nba.note, /NFL games today/);
  });

  void it("stake is whole dollars between 1 and 10,000", () => {
    assert.equal(clampStake(undefined), 100);
    assert.equal(clampStake("250"), 250);
    assert.equal(clampStake(0), 1);
    assert.equal(clampStake(1e9), 10_000);
    assert.equal(clampStake("abc"), 100);
  });

  void it("a one-sided book gives a one-sided away book", () => {
    assert.deepEqual(sideBook({ ...POLY, homeBidBps: null }, "away"), {
      bidBps: 3900,
      askBps: null,
    });
  });
});

void describe("history for the same team on every platform", () => {
  void it("one shape per platform, and which market each read", async () => {
    const asked: string[] = [];
    const h = await aggregateHistory(
      deps({
        polymarketHistory: (slug, side) => {
          asked.push(`poly:${slug}:${side}`);
          return Promise.resolve({ history: [{ t: 1796072431, p: 0.4 }] });
        },
        kalshiCandles: (ticker, abbr) => {
          asked.push(`kalshi:${ticker}:${abbr}`);
          return Promise.resolve({ candlesticks: [] });
        },
      }),
      { providerEventId: "401", side: "away" },
      NOW,
    );
    assert.equal(h.status, "ok");
    assert.equal(h.team, "Jacksonville Jaguars");
    assert.deepEqual(asked.sort(), [
      "kalshi:KXNFLGAME-26DEC13JACCHI:JAC",
      "poly:nfl-jax-chi-2026-12-13:away",
    ]);
    const [m, p, k] = h.series;
    assert.deepEqual(m.status === "ok" && m.points, [
      { t: "2026-12-07T17:55:00.000Z", price: 0.39 },
    ]);
    assert.deepEqual(p.status === "ok" && p.points, [
      { t: "2026-11-30T21:00:31.000Z", price: 0.4 },
    ]);
    assert.equal(k.status, "unavailable", "no points returned is said, not filled");
  });

  void it("defaults to the sportsbook favourite; a failed read is unavailable", async () => {
    const h = await aggregateHistory(
      deps({ polymarketHistory: () => Promise.reject(new Error("boom")) }, { kalshi: [] }),
      { providerEventId: "401" },
      NOW,
    );
    assert.equal(h.status, "ok");
    assert.equal(h.side, "home");
    assert.deepEqual(
      h.series.map((s) => s.status),
      ["ok", "unavailable", "no_market"],
    );
  });

  void it("an unknown game is not_found", async () => {
    assert.equal(
      (await aggregateHistory(deps(), { providerEventId: "999" }, NOW)).status,
      "not_found",
    );
  });
});

void describe("the public history reads", () => {
  const events = [
    {
      markets: [
        { sportsMarketType: "spreads", clobTokenIds: '["1111111", "2222222"]' },
        { sportsMarketType: "moneyline", clobTokenIds: '["3333333", "4444444"]' },
      ],
    },
  ];

  void it("Polymarket lists the away token first", () => {
    assert.equal(polymarketTokenFor(events, "away"), "3333333");
    assert.equal(polymarketTokenFor(events, "home"), "4444444");
    assert.equal(polymarketTokenFor([], "home"), null);
    assert.equal(
      polymarketTokenFor([{ markets: [{ sportsMarketType: "moneyline" }] }], "home"),
      null,
    );
  });

  void it("reads the event by slug, then the side's token history", async () => {
    const urls: string[] = [];
    const fetchImpl = (url: string) => {
      urls.push(url);
      return Promise.resolve(
        new Response(JSON.stringify(url.includes("gamma") ? events : { history: [] })),
      );
    };
    await fetchPolymarketHistory("nfl-jax-chi-2026-12-13", "home", fetchImpl);
    assert.deepEqual(urls, [
      "https://gamma-api.polymarket.com/events?slug=nfl-jax-chi-2026-12-13",
      "https://clob.polymarket.com/prices-history?market=4444444&interval=max&fidelity=60",
    ]);
    await assert.rejects(fetchPolymarketHistory("../etc", "home", fetchImpl));
  });

  void it("Kalshi candles are asked for the team's own market, hourly, 30 days back", async () => {
    const urls: string[] = [];
    const fetchImpl = (url: string) => {
      urls.push(url);
      return Promise.resolve(new Response(JSON.stringify({ candlesticks: [] })));
    };
    await fetchKalshiCandles("KXNFLGAME-26DEC13JACCHI", "CHI", NOW.getTime(), fetchImpl);
    assert.deepEqual(urls, [
      "https://api.elections.kalshi.com/trade-api/v2/series/KXNFLGAME/markets/KXNFLGAME-26DEC13JACCHI-CHI/candlesticks?start_ts=1794074400&end_ts=1796666400&period_interval=60",
    ]);
    await assert.rejects(fetchKalshiCandles("bad ticker", "CHI", 0, fetchImpl));
    await assert.rejects(
      fetchKalshiCandles("KXNFLGAME-26DEC13JACCHI", "CHI", NOW.getTime(), () =>
        Promise.resolve(new Response("{}", { status: 429 })),
      ),
    );
  });
});

void describe("mantua_compare_platforms (chat)", () => {
  void it("returns the same comparison, the page path, and on request the history summary", async () => {
    const r = await comparePlatforms(
      deps(),
      { query: "where can I trade Bears–Jaguars", includeHistory: true },
      NOW,
    );
    assert.equal(r["status"], "ok");
    assert.equal(
      r["comparePath"],
      "/?open=compare&q=where%20can%20I%20trade%20Bears%E2%80%93Jaguars",
    );
    const results = r["results"] as { platforms: PlatformMarket[] }[];
    assert.deepEqual(
      results[0].platforms.map((p) => p.platform),
      ["mantua", "polymarket", "kalshi"],
    );
    const history = r["history"] as { csvPath: string; series: { platform: string }[] };
    assert.equal(
      history.csvPath,
      "/api/markets/aggregate/history?providerEventId=401&side=home&format=csv",
    );
    assert.equal(history.series.length, 3);
    assert.doesNotMatch(JSON.stringify(r), /x402|marketplace/i);
  });

  void it("a missing query is bad_input; an unmatched one is no_match", async () => {
    assert.equal((await comparePlatforms(deps(), {}, NOW))["status"], "bad_input");
    assert.equal((await comparePlatforms(deps(), { query: "zzzz" }, NOW))["status"], "no_match");
  });
});
