/**
 * Beta iteration 1 — the market aggregator's two public reads: query
 * validation, the JSON bodies, the 404 for an unknown game and the CSV
 * download. Data comes from injected fakes.
 */
import assert from "node:assert/strict";
import express from "express";
import { after, before, describe, it } from "node:test";
import type { Server } from "node:http";
import type { AggregatorDeps } from "../lib/aggregator/aggregate.ts";
import type { EventRow } from "../lib/sports/agent-sports-tools.ts";
import { makeAggregateRateLimiter } from "../middleware/rate-limit.ts";
import { createMarketAggregateRouter } from "./market-aggregate.ts";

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
  startsAt: new Date(Date.now() + 5 * 86_400_000),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
  homeWinProbabilityBps: 6080,
};

const stakes: bigint[] = [];
const DEPS: AggregatorDeps = {
  dbx: {
    listLeagues: () => Promise.resolve([{ id: "lg-nfl", slug: "nfl", name: "NFL" }] as never),
    listEventsForLeague: () => Promise.resolve([EVENT]),
    getEventByProviderEventId: (id) => Promise.resolve(id === "401" ? EVENT : null),
    listMarketsForEvent: () =>
      Promise.resolve([
        {
          marketId: "0xm0",
          eventId: "ev-1",
          marketType: "moneyline",
          outcomeIndex: 0,
          state: "open",
          poolId: "0xpool",
          openingProbability: null,
        },
      ]),
    listMarketPrices: () =>
      Promise.resolve([
        {
          impliedProbability: "0.61",
          source: "pool",
          liquidityRaw: null,
          capturedAt: new Date("2026-12-07T17:55:00Z"),
        },
      ]),
    listMarketFillsSince: () => Promise.resolve([]),
  },
  readVenues: () => Promise.resolve({ polymarket: [], kalshi: null, notes: { kalshi: "down" } }),
  mantuaQuote: (a) => {
    stakes.push(a.amountRaw);
    return Promise.resolve({ amountOutRaw: "400000000", feeUsdcRaw: "200000", ratePips: 4000 });
  },
  polymarketHistory: () => Promise.resolve({ history: [] }),
  kalshiCandles: () => Promise.resolve({ candlesticks: [] }),
  appUrl: "https://mantua.ai",
};

let server: Server;
let origin = "";

before(async () => {
  const app = express();
  // No limiter on the app the other cases share: they test the reads.
  app.use(
    createMarketAggregateRouter(DEPS, false, (_req, _res, next) => {
      next();
    }),
  );
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      resolve();
    });
  });
  const addr = server.address();
  origin = `http://127.0.0.1:${typeof addr === "object" && addr ? String(addr.port) : ""}`;
});

after(() => {
  server.close();
});

void describe("GET /api/markets/aggregate", () => {
  void it("the cost is worked per request: an odd stake on the same search", async () => {
    const res = await fetch(`${origin}/api/markets/aggregate?q=bears&stake=7`);
    const body = (await res.json()) as { stakeUsd: number };
    assert.equal(body.stakeUsd, 7);
    assert.equal(stakes.at(-1), 7_000_000n);
  });

  void it("one search answers with every platform, the stake passed through", async () => {
    const res = await fetch(`${origin}/api/markets/aggregate?q=bears&stake=250`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      status: string;
      stakeUsd: number;
      results: { team: string; platforms: { platform: string; status: string }[] }[];
    };
    assert.equal(body.status, "ok");
    assert.equal(body.stakeUsd, 250);
    assert.equal(body.results[0]?.team, "Chicago Bears");
    assert.deepEqual(
      body.results[0]?.platforms.map((p) => [p.platform, p.status]),
      [
        ["mantua", "ok"],
        ["polymarket", "no_market"],
        ["kalshi", "unavailable"],
      ],
    );
    assert.equal(stakes.at(-1), 250_000_000n);
  });

  void it("an unmatched search is a 200 that says so", async () => {
    const res = await fetch(`${origin}/api/markets/aggregate?q=zzzz`);
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { status: string }).status, "no_match");
  });

  void it("rejects a missing search, a bad stake, a bad side and an unknown league", async () => {
    for (const qs of [
      "",
      "q=b",
      "q=bears&stake=0",
      "q=bears&stake=1e9",
      "q=bears&side=both",
      "q=bears&league=cricket",
    ]) {
      const res = await fetch(`${origin}/api/markets/aggregate?${qs}`);
      assert.equal(res.status, 400, qs);
    }
  });
});

void describe("GET /api/markets/aggregate/history", () => {
  void it("JSON: one series entry per platform", async () => {
    const res = await fetch(`${origin}/api/markets/aggregate/history?providerEventId=401`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      team: string;
      series: { platform: string; status: string }[];
    };
    assert.equal(body.team, "Chicago Bears");
    assert.deepEqual(
      body.series.map((s) => [s.platform, s.status]),
      [
        ["mantua", "ok"],
        ["polymarket", "no_market"],
        ["kalshi", "unavailable"],
      ],
    );
  });

  void it("CSV: a download in the common shape", async () => {
    const res = await fetch(
      `${origin}/api/markets/aggregate/history?providerEventId=401&side=home&format=csv`,
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/csv/);
    assert.equal(
      res.headers.get("content-disposition"),
      'attachment; filename="mantua-price-history-401-home.csv"',
    );
    assert.equal(
      await res.text(),
      "timestamp,platform,team,price\n2026-12-07T17:55:00.000Z,mantua,Chicago Bears,0.61\n",
    );
  });

  void it("an unknown game is 404; a malformed id is 400", async () => {
    assert.equal(
      (await fetch(`${origin}/api/markets/aggregate/history?providerEventId=999`)).status,
      404,
    );
    assert.equal(
      (await fetch(`${origin}/api/markets/aggregate/history?providerEventId=a%20b`)).status,
      400,
    );
  });
});

// Its own app and its own limiter, built with the skip off: the shared
// limiters are skipped in development, which is what an unset NODE_ENV is.
void describe("the aggregator's limiter", () => {
  let limitedServer: Server;
  let limitedOrigin = "";

  before(async () => {
    const app = express();
    app.use(
      createMarketAggregateRouter(DEPS, false, makeAggregateRateLimiter({ skip: () => false })),
    );
    await new Promise<void>((resolve) => {
      limitedServer = app.listen(0, () => {
        resolve();
      });
    });
    const addr = limitedServer.address();
    limitedOrigin = `http://127.0.0.1:${typeof addr === "object" && addr ? String(addr.port) : ""}`;
  });

  after(() => {
    limitedServer.close();
  });

  void it("answers 429 once a caller passes 60 reads in a minute", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) {
      const res = await fetch(
        `${limitedOrigin}/api/markets/aggregate?q=bears&stake=${String(i + 1)}`,
      );
      statuses.push(res.status);
      if (i < 60) await res.arrayBuffer();
      else assert.equal(((await res.json()) as { code: string }).code, "RATE_LIMITED");
    }
    assert.deepEqual(statuses.slice(0, 60), Array<number>(60).fill(200), "60 reads are served");
    assert.equal(statuses[60], 429, "the 61st is refused");
    const history = await fetch(
      `${limitedOrigin}/api/markets/aggregate/history?providerEventId=401`,
    );
    assert.equal(history.status, 429, "the history read shares the allowance");
  });
});
