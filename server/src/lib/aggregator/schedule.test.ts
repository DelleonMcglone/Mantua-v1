import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketPriceRow, MarketRow } from "../sports/agent-sports-tools.ts";
import type { RawVenueGame } from "../schedule/venue-games.ts";
import { aggregateHistory, aggregateMarkets, type AggregatorDeps } from "./aggregate.ts";
import { fetchKalshiMarketCandles, fetchPolymarketTokenHistory } from "./history-fetch.ts";
import { scheduleDefaultSide, splitDrawWord, type ScheduleGameRow } from "./schedule.ts";
import type { PlatformMarket } from "./types.ts";

const NOW = new Date("2026-12-19T09:00:00Z");

const GAME: ScheduleGameRow = {
  id: "ev-epl-1",
  leagueId: "lg-epl",
  league: "epl",
  providerEventId: "740001",
  homeTeam: "Brentford",
  awayTeam: "Newcastle United",
  homeTeamKey: null,
  awayTeamKey: null,
  homeTeamId: null,
  awayTeamId: null,
  startsAt: new Date("2026-12-19T15:00:00Z"),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
  homeWinProbabilityBps: 4700,
  lineDrawBps: 2700,
};

const NBA: ScheduleGameRow = {
  ...GAME,
  id: "ev-nba-1",
  leagueId: "lg-nba",
  league: "nba",
  providerEventId: "401800",
  homeTeam: "Cleveland Cavaliers",
  awayTeam: "San Antonio Spurs",
  startsAt: new Date("2026-12-20T00:30:00Z"),
  homeWinProbabilityBps: 6000,
  lineDrawBps: null,
};

// Mantua has the soccer game's three markets.
const MARKETS: MarketRow[] = [0, 1, 2].map((outcomeIndex) => ({
  marketId: `0xs${String(outcomeIndex)}`,
  eventId: "ev-epl-1",
  marketType: "moneyline",
  outcomeIndex,
  state: "open",
  poolId: "0xpool",
  openingProbability: null,
}));

const PRICES: Record<string, MarketPriceRow[]> = {
  "0xs2": [
    {
      impliedProbability: "0.26",
      source: "pool",
      liquidityRaw: "2000000000",
      capturedAt: new Date("2026-12-19T08:55:00Z"),
    },
  ],
};

const side = (label: string, bps: number, historyKey: string) => ({
  label,
  bps,
  bidBps: bps - 50,
  askBps: bps + 50,
  historyKey,
});

const POLY_EPL: RawVenueGame = {
  venue: "polymarket",
  id: "epl-bre-new-2026-12-19",
  title: "Brentford FC vs. Newcastle United FC",
  url: "https://polymarket.com/event/epl-bre-new-2026-12-19",
  startUtc: "2026-12-19T15:00:00.000Z",
  dateEastern: null,
  teams: [side("Brentford FC", 4950, "1111111"), side("Newcastle United FC", 2550, "2222222")],
  draw: side("Draw (Brentford FC vs. Newcastle United FC)", 2500, "3333333"),
  liquidityUsd: 60_000,
  volumeUsd: null,
  updatedAt: null,
  live: false,
  acceptingOrders: true,
};

const KALSHI_EPL: RawVenueGame = {
  venue: "kalshi",
  id: "KXEPLGAME-26DEC19BRENEW",
  title: "Newcastle v Brentford",
  url: "https://kalshi.com/markets/kxeplgame",
  startUtc: null,
  dateEastern: "2026-12-19",
  // Kalshi's order: the matcher sets home and away by name.
  teams: [
    side("Newcastle", 2600, "KXEPLGAME-26DEC19BRENEW-NEW"),
    side("Brentford", 4800, "KXEPLGAME-26DEC19BRENEW-BRE"),
  ],
  draw: side("Tie", 2400, "KXEPLGAME-26DEC19BRENEW-TIE"),
  liquidityUsd: null,
  volumeUsd: 9_000,
  updatedAt: null,
  live: false,
  acceptingOrders: true,
};

const calls: string[] = [];

function deps(over: Partial<AggregatorDeps["schedule"] & object> = {}): AggregatorDeps {
  return {
    dbx: {
      listLeagues: () => Promise.resolve([{ id: "lg-nfl", slug: "nfl", name: "NFL" }] as never),
      listEventsForLeague: () => Promise.resolve([]),
      getEventByProviderEventId: () => Promise.resolve(null),
      listMarketsForEvent: (id) => Promise.resolve(id === "ev-epl-1" ? MARKETS : []),
      listMarketPrices: (id) => Promise.resolve(PRICES[id] ?? []),
      listMarketFillsSince: () => Promise.resolve([]),
    },
    readVenues: () => Promise.resolve({ polymarket: [], kalshi: [], notes: {} }),
    mantuaQuote: (a) => {
      calls.push(`quote:${String(a.outcomeIndex)}`);
      return Promise.resolve({ amountOutRaw: "380000000", feeUsdcRaw: "95000", ratePips: 4000 });
    },
    polymarketHistory: () => Promise.reject(new Error("not the NFL reader")),
    kalshiCandles: () => Promise.reject(new Error("not the NFL reader")),
    appUrl: "https://mantua.ai",
    schedule: {
      games: (_now, league) =>
        Promise.resolve([GAME, NBA].filter((g) => league === undefined || g.league === league)),
      game: (id, league) =>
        Promise.resolve(
          [GAME, NBA].find((g) => g.providerEventId === id && g.league === league) ?? null,
        ),
      venues: (league) =>
        Promise.resolve(
          league === "epl"
            ? { polymarket: [POLY_EPL], kalshi: [KALSHI_EPL], notes: {}, readAtMs: NOW.getTime() }
            : { polymarket: [], kalshi: null, notes: { kalshi: "503" }, readAtMs: NOW.getTime() },
        ),
      polymarketTokenHistory: (token) => {
        calls.push(`poly:${token}`);
        return Promise.resolve({ history: [{ t: 1797670000, p: 0.25 }] });
      },
      kalshiMarketCandles: (ticker) => {
        calls.push(`kalshi:${ticker}`);
        return Promise.resolve({
          candlesticks: [{ end_period_ts: 1797670000, price: { close_dollars: "0.2400" } }],
        });
      },
      ...over,
    },
  };
}

type Ok = Extract<PlatformMarket, { status: "ok" }>;
const ok = (p: PlatformMarket | undefined): Ok => {
  assert.ok(p);
  assert.equal(p.status, "ok");
  return p;
};

void describe("the comparison off the NFL (D-183)", () => {
  void it("finds a team in another league when the NFL has no match, priced on all three", async () => {
    const r = await aggregateMarkets(deps(), { query: "Brentford Newcastle" }, NOW);
    assert.equal(r.status, "ok");
    assert.equal(r.league, "epl");
    const [g] = r.results;
    assert.ok(g);
    assert.equal(g.matchup, "Brentford v Newcastle United");
    assert.equal(g.team, "Brentford");
    assert.equal(g.league, "epl");
    assert.equal(g.drawQuery, "Brentford Newcastle United draw");
    assert.equal(
      g.historyPath,
      "/api/markets/aggregate/history?providerEventId=740001&side=home&league=epl",
    );
    const [m, p, k] = g.platforms.map(ok);
    assert.equal(m.priceBps, null, "the home market has no price captured: none is made up");
    assert.equal(p.priceBps, 4950);
    assert.equal(k.priceBps, 4800, "Kalshi's teams were the other way round");
    assert.match(k.notes.join(" "), /list of Premier League games/);
  });

  void it("prices the Draw when the search says so, on Mantua's Draw market too", async () => {
    calls.length = 0;
    const r = await aggregateMarkets(
      deps(),
      { query: "Brentford Newcastle draw", stakeUsd: 100 },
      NOW,
    );
    assert.equal(r.status, "ok");
    const [g] = r.results;
    assert.ok(g);
    assert.equal(g.side, "draw");
    assert.equal(g.team, "Draw");
    assert.equal(g.teamQuery, "Brentford Newcastle United");
    assert.equal(g.drawQuery, undefined);
    const [m, p, k] = g.platforms.map(ok);
    assert.equal(m.priceBps, 2600);
    assert.equal(m.marketTitle, "Draw, Brentford v Newcastle United");
    assert.match(m.url, /side=2&starts=\d{10}$/);
    assert.equal(p.priceBps, 2500);
    assert.equal(k.priceBps, 2400);
    assert.deepEqual([p.bidBps, p.askBps], [2450, 2550], "the Draw's own book");
    assert.ok(calls.includes("quote:2"), "Mantua's pool quoted the Draw");
  });

  void it("never gives a two-way game a Draw, and says a venue that failed is unavailable", async () => {
    const r = await aggregateMarkets(deps(), { query: "Cavaliers draw", league: "nba" }, NOW);
    assert.equal(r.status, "ok");
    const [g] = r.results;
    assert.ok(g);
    assert.equal(g.side, "home");
    assert.equal(g.matchup, "San Antonio Spurs @ Cleveland Cavaliers");
    assert.equal(g.drawQuery, undefined);
    assert.deepEqual(
      g.platforms.map((x) => x.status),
      ["no_market", "no_market", "unavailable"],
    );
  });

  void it("keeps to the NFL when the NFL matches, and refuses an unknown league", async () => {
    const r = await aggregateMarkets(deps(), { query: "zzz", league: "cricket" }, NOW);
    assert.equal(r.status, "no_match");
    const none = await aggregateMarkets(deps(), { query: "Nobody Rovers" }, NOW);
    assert.equal(none.status, "no_match");
    assert.match(none.note, /any league/);
  });

  void it("reads each side's history by its own token and market", async () => {
    calls.length = 0;
    const h = await aggregateHistory(
      deps(),
      { providerEventId: "740001", side: "draw", league: "epl" },
      NOW,
    );
    assert.equal(h.status, "ok");
    assert.equal(h.team, "Draw");
    assert.deepEqual(
      h.series.map((s) => s.status),
      ["ok", "ok", "ok"],
    );
    assert.ok(calls.includes("poly:3333333"));
    assert.ok(calls.includes("kalshi:KXEPLGAME-26DEC19BRENEW-TIE"));
    const unknown = await aggregateHistory(deps(), { providerEventId: "nope", league: "epl" }, NOW);
    assert.equal(unknown.status, "not_found");
  });

  void it("opens a game by id on its sportsbook favourite, never the Draw", () => {
    assert.equal(scheduleDefaultSide(GAME).side, "home");
    assert.equal(
      scheduleDefaultSide({ homeWinProbabilityBps: 3000, lineDrawBps: 2800 }).side,
      "away",
    );
    assert.deepEqual(splitDrawWord("Arsenal v Chelsea Draw"), {
      query: "arsenal v chelsea",
      draw: true,
    });
  });

  void it("asks the venues' history endpoints for one side's own token or market", async () => {
    const urls: string[] = [];
    const fake = (url: string) => {
      urls.push(url);
      return Promise.resolve(new Response("{}", { status: 200 }));
    };
    await fetchPolymarketTokenHistory("3333333", fake);
    await fetchKalshiMarketCandles("KXEPLGAME-26DEC19BRENEW-TIE", NOW.getTime(), fake);
    assert.match(urls[0] ?? "", /v2\/prices-history\?token_id=3333333&/);
    assert.match(
      urls[1] ?? "",
      /series\/KXEPLGAME\/markets\/KXEPLGAME-26DEC19BRENEW-TIE\/candlesticks\?/,
    );
    await assert.rejects(fetchPolymarketTokenHistory("abc", fake));
  });
});
