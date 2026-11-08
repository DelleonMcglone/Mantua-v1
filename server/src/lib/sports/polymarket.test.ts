import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchPolymarketNflGames, parseGammaEvent } from "./polymarket.ts";

/** Trimmed from the live Gamma response for HOU @ LAC, 2026-11-08. */
export const GAMMA_EVENT = {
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
      liquidityNum: 22471,
      sportsMarketType: "spreads",
      line: -1.5,
      gameStartTime: "2026-11-08 21:05:00+00",
    },
    {
      slug: "nfl-hou-lac-2026-11-08-spread-away-7pt5",
      question: "Spread: Texans (-7.5)",
      outcomes: '["Texans", "Chargers"]',
      outcomePrices: '["0.52", "0.48"]',
      liquidityNum: 9800,
      sportsMarketType: "spreads",
      line: -7.5,
      gameStartTime: "2026-11-08 21:05:00+00",
    },
    {
      slug: "nfl-hou-lac-2026-11-08-total-44pt5",
      question: "Texans vs. Chargers: O/U 44.5",
      outcomes: '["Over", "Under"]',
      outcomePrices: '["0.505", "0.495"]',
      liquidityNum: 1287,
      sportsMarketType: "totals",
      line: 44.5,
      gameStartTime: "2026-11-08 21:05:00+00",
    },
    {
      // An untraded placeholder: exactly even, five dollars deep. Never a line.
      slug: "nfl-hou-lac-2026-11-08-total-34pt5",
      question: "Texans vs. Chargers: O/U 34.5",
      outcomes: '["Over", "Under"]',
      outcomePrices: '["0.5", "0.5"]',
      liquidityNum: 5.05,
      sportsMarketType: "totals",
      line: 34.5,
      gameStartTime: "2026-11-08 21:05:00+00",
    },
    {
      slug: "nfl-hou-lac-2026-11-08-total-30pt5",
      question: "Texans vs. Chargers: O/U 30.5",
      outcomes: '["Over", "Under"]',
      outcomePrices: '["1", "0"]',
      closed: true,
      sportsMarketType: "totals",
      line: 30.5,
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

describe("Polymarket Gamma parsing (Task 111 / 112)", () => {
  it("keeps the moneyline market, reads the away-first outcomes and the mids in bps", () => {
    const g = parseGammaEvent(GAMMA_EVENT);
    assert.ok(g);
    assert.equal(g.venue, "polymarket");
    assert.equal(g.id, "nfl-hou-lac-2026-11-08");
    assert.equal(g.awayLabel, "Texans");
    assert.equal(g.homeLabel, "Chargers");
    assert.equal(g.gameStartUtc, "2026-11-08T21:05:00.000Z");
    assert.equal(g.gameDateEastern, null);
    assert.equal(g.awayBps, 9350);
    assert.equal(g.homeBps, 650);
    // bid/ask are quoted on the away outcome; the home side is their complement.
    assert.equal(g.homeBidBps, 600);
    assert.equal(g.homeAskBps, 700);
    assert.equal(g.liquidityUsd, 434352.4187);
    assert.equal(g.live, true);
    assert.equal(g.url, "https://polymarket.com/event/nfl-hou-lac-2026-11-08");
  });

  it("picks the spread and total nearest even money and skips closed or shallow markets (Task 112)", () => {
    const g = parseGammaEvent(GAMMA_EVENT);
    assert.ok(g);
    assert.deepEqual(g.spread, { team: "Texans", line: 7.5, coverBps: 5200 });
    assert.deepEqual(g.total, { line: 44.5, overBps: 5050 });
    const noLines = parseGammaEvent({ ...GAMMA_EVENT, markets: [GAMMA_EVENT.markets[5]] });
    assert.ok(noLines);
    assert.equal(noLines.spread, null);
    assert.equal(noLines.total, null);
  });

  it("rejects events without a moneyline, with odd slugs, or with malformed prices", () => {
    assert.equal(parseGammaEvent({ ...GAMMA_EVENT, markets: [GAMMA_EVENT.markets[0]] }), null);
    assert.equal(parseGammaEvent({ ...GAMMA_EVENT, slug: "<script>" }), null);
    const bad = structuredClone(GAMMA_EVENT);
    bad.markets[5].outcomePrices = '["1.5", "x"]';
    assert.equal(parseGammaEvent(bad), null);
  });

  it("strips markup and control characters from third-party strings", () => {
    const g = parseGammaEvent({
      ...GAMMA_EVENT,
      title: "Texans <b>vs.</b> Chargers\u0007",
      markets: [{ ...GAMMA_EVENT.markets[5], outcomes: '["Tex<ans", "Char\\u0001gers"]' }],
    });
    assert.ok(g);
    assert.equal(g.title, "Texans bvs./b Chargers");
    assert.equal(g.awayLabel, "Texans");
    assert.equal(g.homeLabel, "Chargers");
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
