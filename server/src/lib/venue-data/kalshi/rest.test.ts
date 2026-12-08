import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { VenueFeed } from "../feed.ts";
import { MemorySink } from "../sink-memory.ts";
import { runFeed } from "../runner.ts";
import { RECORDER, recorderWindow } from "../recorder.ts";
import {
  CHI_MIA,
  KICK_CHI_MIA,
  OPEN_MARKETS,
  SCHEDULE,
  bookBody,
  fakeHttp,
  market,
} from "./fake.ts";
import { kalshiPermit, type KalshiPermit } from "./gate.ts";
import { BOOK_DEPTH, kalshiAdapter } from "./rest.ts";

function permit(): KalshiPermit {
  const r = kalshiPermit(
    { KALSHI_RECORDING: "1" },
    {
      authorized: true,
      grantedOn: "2027-01-05",
      covers: ["storage", "internal_benchmarking"],
      reference: "test grant",
    },
  );
  if (!r.ok) throw new Error(r.reason);
  return r.permit;
}

const NOW = KICK_CHI_MIA - 6 * 3_600_000;
const SETTLED = [
  market("KXNFLGAME-26DEC13CHIMIA", "CHI", "Chicago", {
    status: "finalized",
    settlement_value_dollars: "1.0000",
  }),
  market("KXNFLGAME-26DEC13CHIMIA", "MIA", "Miami", {
    status: "finalized",
    settlement_value_dollars: "0.0000",
  }),
];

function harness(routes: Record<string, unknown>, t0 = NOW) {
  let now = t0;
  const sink = new MemorySink(SCHEDULE);
  const { http, asked } = fakeHttp(routes);
  const adapter = kalshiAdapter(permit(), { http, now: () => now, games: () => sink.games() });
  const feed = new VenueFeed({
    adapter,
    sink,
    now: () => now,
    approved: [],
    snapshotMinIntervalMs: RECORDER.snapshotMinIntervalMs,
  });
  return {
    adapter,
    feed,
    sink,
    asked,
    now: () => now,
    tick: (ms: number) => {
      now += ms;
    },
  };
}

void describe("kalshiAdapter — discovery", () => {
  void it("lists open and recently settled KXNFLGAME markets from the public host", async () => {
    const h = harness({
      "/markets?series_ticker=KXNFLGAME": { markets: OPEN_MARKETS, cursor: "" },
    });
    await h.adapter.discover(recorderWindow(NOW));
    assert.equal(h.asked.length, 2);
    assert.ok(
      h.asked.every((u) => u.startsWith("https://external-api.kalshi.com/trade-api/v2/markets?")),
    );
    assert.ok(h.asked.some((u) => u.includes("status=open")));
    const since = Math.floor((NOW - 24 * 3_600_000) / 1000);
    assert.ok(h.asked.some((u) => u.includes(`min_settled_ts=${String(since)}`)));
  });
  void it("keeps open games kicking off inside the window", async () => {
    const h = harness({
      "/markets?series_ticker=KXNFLGAME": { markets: OPEN_MARKETS, cursor: "" },
    });
    const narrow = { from: KICK_CHI_MIA - 1, to: KICK_CHI_MIA + 1 };
    const cs = await h.adapter.discover(narrow);
    assert.deepEqual(
      cs.map((c) => c.contractId),
      [`${CHI_MIA}-CHI`, `${CHI_MIA}-MIA`],
    );
  });
  void it("follows a page cursor until it is empty", async () => {
    let calls = 0;
    const pages = harnessPages(() => (calls += 1));
    const cs = await kalshiAdapter(permit(), {
      http: pages,
      now: () => NOW,
      games: () => Promise.resolve(SCHEDULE),
    }).discover(recorderWindow(NOW));
    assert.equal(cs.length, 4);
    assert.equal(calls, 3); // open: two pages; settled: one
  });
});

function harnessPages(count: () => void) {
  const { http } = fakeHttp({});
  return {
    ...http,
    fetch: (url: string) => {
      count();
      if (url.includes("status=open") && !url.includes("cursor=")) {
        return Promise.resolve(Response.json({ markets: OPEN_MARKETS.slice(0, 2), cursor: "p2" }));
      }
      if (url.includes("cursor=p2")) {
        return Promise.resolve(Response.json({ markets: OPEN_MARKETS.slice(2), cursor: "" }));
      }
      return Promise.resolve(Response.json({ markets: [], cursor: "" }));
    },
  };
}

void describe("kalshiAdapter — books", () => {
  void it("reads each book with a depth limit and fails only when no book could be read", async () => {
    const h = harness({
      [`/markets/${CHI_MIA}-CHI/orderbook`]: bookBody([["0.44", "10.00"]], [["0.54", "10.00"]]),
      [`/markets/${CHI_MIA}-MIA/orderbook`]: 500,
    });
    const books = await h.adapter.snapshot([`${CHI_MIA}-CHI`, `${CHI_MIA}-MIA`]);
    assert.deepEqual(
      books.map((b) => b.contractId),
      [`${CHI_MIA}-CHI`],
    );
    assert.ok(h.asked.some((u) => u.endsWith(`/orderbook?depth=${String(BOOK_DEPTH)}`)));
    await assert.rejects(h.adapter.snapshot([`${CHI_MIA}-MIA`]), /no Kalshi book could be read/);
  });
});

void describe("the Kalshi feed under the recorder's settings", () => {
  const ROUTES = {
    "/markets?series_ticker=KXNFLGAME&limit=1000&status=open": {
      markets: OPEN_MARKETS,
      cursor: "",
    },
    "/markets?series_ticker=KXNFLGAME&limit=1000&min_settled_ts": { markets: [], cursor: "" },
    "/markets/": bookBody([["0.44", "10.00"]], [["0.54", "10.00"]]),
  };

  void it("follows the scheduled games and polls every 10 s; an unchanged book is stored once", async () => {
    const h = harness(ROUTES);
    const r = await runFeed(h.feed, {
      now: h.now,
      sleep: (ms) => {
        h.tick(ms);
        return Promise.resolve();
      },
      durationMs: 120_000,
      refreshEveryMs: RECORDER.kalshiRefreshMs,
      window: () => recorderWindow(h.now()),
    });
    assert.equal(r.discoveries, 1);
    assert.equal(r.refreshes, 12);
    assert.equal(h.feed.followed().length, 4);
    assert.equal(h.sink.books.filter((b) => b.s.contractId === `${CHI_MIA}-CHI`).length, 1);
    const top = h.sink.tops.find((t) => t.contractId === `${CHI_MIA}-CHI`);
    assert.deepEqual([top?.top.bestBid, top?.top.bestAsk], [0.44, 0.46]);
    assert.ok(h.sink.heartbeats.every((b) => b.contracts === 4 && b.fresh === 4));
  });

  void it("a changed book is stored once its minute has passed, not before", async () => {
    let yes = "0.44";
    const h = harness({});
    const { http } = fakeHttp({
      "/markets?series_ticker=KXNFLGAME&limit=1000&status=open": {
        markets: OPEN_MARKETS,
        cursor: "",
      },
      "/markets?series_ticker=KXNFLGAME&limit=1000&min_settled_ts": { markets: [], cursor: "" },
    });
    const adapter = kalshiAdapter(permit(), {
      http: {
        ...http,
        fetch: (url, init) =>
          url.includes("/orderbook")
            ? Promise.resolve(Response.json(bookBody([[yes, "10.00"]], [["0.54", "10.00"]])))
            : http.fetch(url, init),
      },
      now: h.now,
      games: () => h.sink.games(),
    });
    const feed = new VenueFeed({
      adapter,
      sink: h.sink,
      now: h.now,
      approved: [],
      snapshotMinIntervalMs: RECORDER.snapshotMinIntervalMs,
    });
    await feed.discover(recorderWindow(h.now()));
    const id = `${CHI_MIA}-CHI`;
    await feed.refresh([id]); // first book: stored
    yes = "0.45";
    h.tick(10_000);
    await feed.refresh([id]); // changed, 10 s later: top stored, book not yet
    h.tick(50_000);
    await feed.refresh([id]); // still the changed book, 60 s after the first: stored
    await feed.flush();
    assert.deepEqual(
      h.sink.books.filter((b) => b.s.contractId === id).map((b) => b.s.receivedAt - NOW),
      [0, 60_000],
    );
    assert.deepEqual(
      h.sink.tops.filter((t) => t.contractId === id).map((t) => t.top.bestBid),
      [0.44, 0.45],
    );
  });

  void it("a settled game's result is stored with its status, and its contracts are not followed", async () => {
    const h = harness(
      {
        "/markets?series_ticker=KXNFLGAME&limit=1000&status=open": { markets: [], cursor: "" },
        "/markets?series_ticker=KXNFLGAME&limit=1000&min_settled_ts": {
          markets: SETTLED,
          cursor: "",
        },
      },
      KICK_CHI_MIA + 6 * 3_600_000,
    );
    const r = await h.feed.discover(recorderWindow(h.now()));
    await h.feed.flush();
    assert.equal(r.followed.length, 0);
    assert.deepEqual(
      h.sink.statusRows.map((s) => [s.contractId, s.status, s.result]),
      [
        [`${CHI_MIA}-CHI`, "settled", "yes"],
        [`${CHI_MIA}-MIA`, "settled", "no"],
      ],
    );
  });
});
