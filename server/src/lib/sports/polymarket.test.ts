import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  fetchPolymarketNflGames,
  matchPolymarketGame,
  nicknameOf,
  parseGammaEvent,
  polymarketQuoteFor,
  polymarketRowFor,
  type PolymarketGame,
} from "./polymarket.ts";
import type { EventRow } from "./agent-sports-tools.ts";

/** Trimmed from the live Gamma response for HOU @ LAC, 2026-11-08. */
const GAMMA_EVENT = {
  id: "1217424",
  slug: "nfl-hou-lac-2026-11-08",
  title: "Texans vs. Chargers",
  endDate: "2026-11-08T21:05:00Z",
  live: true,
  markets: [
    {
      slug: "nfl-hou-lac-2026-11-08-spread-away-1pt5",
      question: "Spread: Texans (-1.5)",
      outcomes: '["Texans", "Chargers"]',
      outcomePrices: '["0.945", "0.055"]',
      sportsMarketType: "spreads",
      gameStartTime: "2026-11-08 21:05:00+00",
    },
    {
      slug: "nfl-hou-lac-2026-11-08",
      question: "Texans vs. Chargers",
      outcomes: '["Texans", "Chargers"]',
      outcomePrices: '["0.935", "0.065"]',
      liquidity: "434352.4187",
      liquidityNum: 434352.4187,
      volume: "1934709.7486000007",
      active: true,
      closed: false,
      sportsMarketType: "moneyline",
      gameStartTime: "2026-11-08 21:05:00+00",
      updatedAt: "2026-11-08T22:59:27.462578Z",
      bestBid: 0.93,
      bestAsk: 0.94,
      acceptingOrders: true,
    },
  ],
};

const NOW = Date.parse("2026-11-08T15:00:00Z");

const event = (over: Partial<EventRow>): EventRow => ({
  id: "e",
  leagueId: "l",
  providerEventId: "401",
  homeTeam: "Los Angeles Chargers",
  awayTeam: "Houston Texans",
  homeTeamKey: "nfl:LAC",
  awayTeamKey: "nfl:HOU",
  homeTeamId: null,
  awayTeamId: null,
  startsAt: new Date("2026-11-08T21:05:00Z"),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
  homeWinProbabilityBps: 3310,
  ...over,
});

describe("Polymarket Gamma parsing (Task 111)", () => {
  it("keeps the moneyline market, reads the away-first outcomes and the mids in bps", () => {
    const g = parseGammaEvent(GAMMA_EVENT);
    assert.ok(g);
    assert.equal(g.slug, "nfl-hou-lac-2026-11-08");
    assert.equal(g.awayNickname, "Texans");
    assert.equal(g.homeNickname, "Chargers");
    assert.equal(g.gameStartUtc, "2026-11-08T21:05:00.000Z");
    assert.equal(g.awayBps, 9350);
    assert.equal(g.homeBps, 650);
    // bid/ask are quoted on the away outcome; the home side is their complement.
    assert.equal(g.homeBidBps, 600);
    assert.equal(g.homeAskBps, 700);
    assert.equal(g.liquidityUsd, 434352.4187);
    assert.equal(g.live, true);
    assert.equal(g.url, "https://polymarket.com/event/nfl-hou-lac-2026-11-08");
  });

  it("rejects events without a moneyline, with odd slugs, or with malformed prices", () => {
    assert.equal(parseGammaEvent({ ...GAMMA_EVENT, markets: [GAMMA_EVENT.markets[0]] }), null);
    assert.equal(parseGammaEvent({ ...GAMMA_EVENT, slug: "<script>" }), null);
    const bad = structuredClone(GAMMA_EVENT);
    bad.markets[1].outcomePrices = '["1.5", "x"]';
    assert.equal(parseGammaEvent(bad), null);
  });

  it("strips markup and control characters from third-party strings", () => {
    const g = parseGammaEvent({
      ...GAMMA_EVENT,
      title: "Texans <b>vs.</b> Chargers\u0007",
      markets: [{ ...GAMMA_EVENT.markets[1], outcomes: '["Tex<ans", "Char\\u0001gers"]' }],
    });
    assert.ok(g);
    assert.equal(g.title, "Texans bvs./b Chargers");
    assert.equal(g.awayNickname, "Texans");
    assert.equal(g.homeNickname, "Chargers");
  });

  it("pages the listing and stops on a short page", async () => {
    const calls: string[] = [];
    const fetchImpl = (url: string): Promise<Response> => {
      calls.push(url);
      const page = Number(new URL(url).searchParams.get("offset")) / 100;
      const body = page === 0 ? Array.from({ length: 100 }, () => GAMMA_EVENT) : [GAMMA_EVENT];
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    };
    const games = await fetchPolymarketNflGames(fetchImpl);
    assert.equal(calls.length, 2);
    assert.equal(games.length, 101);
    assert.match(calls[0] ?? "", /tag_slug=nfl&closed=false&limit=100&offset=0/);
  });

  it("throws on an HTTP failure so the caller says unavailable rather than guessing", async () => {
    await assert.rejects(
      fetchPolymarketNflGames(() => Promise.resolve(new Response("nope", { status: 503 }))),
      /503/,
    );
  });
});

describe("matching Polymarket games to Mantua events", () => {
  const g = parseGammaEvent(GAMMA_EVENT) as PolymarketGame;

  it("matches by nickname on both sides and kickoff within tolerance", () => {
    assert.equal(nicknameOf("San Francisco 49ers"), "49ers");
    assert.equal(nicknameOf("Houston Texans"), "texans");
    assert.equal(matchPolymarketGame(event({}), [g])?.slug, g.slug);
    // Same teams, other venue: no match.
    assert.equal(
      matchPolymarketGame(event({ homeTeam: "Houston Texans", awayTeam: "Los Angeles Chargers" }), [
        g,
      ]),
      null,
    );
    // Same teams a week later: no match.
    assert.equal(
      matchPolymarketGame(event({ startsAt: new Date("2026-11-15T21:05:00Z") }), [g]),
      null,
    );
  });

  it("quotes the SAME team as the row's favourite", () => {
    const home = polymarketQuoteFor(g, "home");
    const away = polymarketQuoteFor(g, "away");
    assert.equal(home.bps, 650);
    assert.equal(away.bps, 9350);
    assert.equal(home.spreadBps, 100);
    assert.equal(home.live, true);
  });

  it("a game live on Polymarket is shown but never compared with the pregame book line", () => {
    const row = polymarketRowFor(event({}), g, NOW);
    assert.equal(row.favorite, "Houston Texans");
    assert.equal(row.favoriteSide, "away");
    assert.equal(row.polymarketBps, 9350);
    assert.equal(row.bookBps, 6690, "the book's probability for the same team (away)");
    assert.equal(row.gapVsBookPoints, null);
    assert.match(row.comparison, /^in play on Polymarket/);
    assert.equal(row.kickoffEastern, "Sun 2026-11-08 16:05 EST");
  });

  it("a pregame match carries the gap Polymarket − book for the favourite", () => {
    const pre = { ...g, live: false, homeBps: 3800, awayBps: 6200 };
    const row = polymarketRowFor(event({}), pre, NOW);
    assert.equal(row.comparison, "pregame");
    assert.equal(row.polymarketBps, 6200);
    assert.equal(row.bookBps, 6690);
    assert.equal(row.gapVsBookPoints, -4.9);
  });

  it("no book line on the feed → no gap, said plainly", () => {
    const pre = { ...g, live: false };
    const row = polymarketRowFor(event({ homeWinProbabilityBps: null }), pre, NOW);
    assert.equal(row.bookBps, null);
    assert.equal(row.gapVsBookPoints, null);
    assert.equal(row.comparison, "no sportsbook line on Mantua's feed");
  });
});
