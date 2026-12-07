import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aggregatePath,
  ago,
  bookLabel,
  cents,
  chartGeometry,
  costLabel,
  feeSourceLinks,
  flippedQuery,
  marketLinkLabel,
  priceTimeLabel,
  parseStake,
  priceCents,
  usd,
  valuesAt,
  volumeLabel,
  type PlatformMarketOk,
  type PlatformSeries,
} from "./aggregator-core.ts";

const market = (over: Partial<PlatformMarketOk>): PlatformMarketOk => ({
  platform: "kalshi",
  label: "Kalshi",
  status: "ok",
  marketTitle: "JAC at CHI",
  marketId: "KXNFLGAME-26DEC13JACCHI",
  url: "https://kalshi.com/markets/kxnflgame",
  priceBps: 6150,
  priceBasis: "mid",
  bidBps: 6100,
  askBps: 6200,
  spreadBps: 100,
  liquidityUsd: null,
  volume: { value: 80_000, unit: "contracts", window: "all time" },
  urlKind: "listing",
  priceAsOf: "2026-12-07T17:58:00Z",
  priceAsOfBasis: "read",
  live: false,
  fee: {
    rule: "r",
    sources: [],
    scheduleVersion: 1,
    ratesConfirmed: true,
    rateSource: null,
    caveat: null,
  },
  cost: { available: false, reason: "x" },
  notes: [],
  ...over,
});

void describe("the request", () => {
  void it("stake is whole dollars inside the bounds", () => {
    assert.equal(parseStake("250"), 250);
    assert.equal(parseStake(" 12.6 "), 13);
    assert.equal(parseStake("0"), 1);
    assert.equal(parseStake("999999"), 10_000);
    assert.equal(parseStake("abc"), 100);
  });

  void it("the path carries the search and the stake", () => {
    assert.equal(
      aggregatePath(" Bears–Jaguars ", 50),
      "/api/markets/aggregate?q=Bears%E2%80%93Jaguars&stake=50",
    );
  });

  void it("flipping names the other team first", () => {
    assert.equal(
      flippedQuery({ team: "Chicago Bears", opponent: "Jacksonville Jaguars" }),
      "Jacksonville Jaguars Chicago Bears",
    );
  });
});

void describe("labels never invent a number", () => {
  void it("prices in cents; a missing one is unavailable", () => {
    assert.equal(cents(6100), "61¢");
    assert.equal(cents(6150), "61.5¢");
    assert.equal(cents(null), "unavailable");
    assert.equal(priceCents(0.6173), "61.7¢");
    assert.equal(priceCents(0.62), "62¢");
    assert.equal(usd(null), "unavailable");
    assert.equal(usd(45_000, 0), "$45,000");
  });

  void it("the book: bid, ask and width; Mantua has a pool, not a book", () => {
    assert.equal(bookLabel(market({})), "61¢ / 62¢ (1¢ wide)");
    assert.equal(bookLabel(market({ bidBps: null, askBps: null, spreadBps: null })), "unavailable");
    assert.equal(bookLabel(market({ bidBps: null, spreadBps: null })), "unavailable / 62¢");
    assert.equal(bookLabel(market({ platform: "mantua" })), "pool, no book");
  });

  void it("volume keeps its unit and window", () => {
    assert.equal(
      volumeLabel({ value: 80_000, unit: "contracts", window: "all time" }),
      "80,000 contracts (all time)",
    );
    assert.equal(volumeLabel({ value: 61, unit: "usd", window: "24h" }), "$61 (24h)");
    assert.equal(volumeLabel(null), "unavailable");
  });

  void it("cost: fee, total and all-in price, or nothing when it could not be worked", () => {
    assert.equal(costLabel({ available: false, reason: "no price" }), null);
    assert.deepEqual(
      costLabel({
        available: true,
        stakeUsd: 100,
        contracts: 161,
        priceUsed: 0.62,
        priceBasis: "ask",
        notionalUsd: 99.82,
        feeUsd: 2.66,
        totalUsd: 102.48,
        effectivePrice: 0.6365,
        note: "",
      }),
      { fee: "$2.66", total: "$102.48", perContract: "63.6¢" },
    );
  });

  void it("age of a quote", () => {
    const now = Date.parse("2026-12-07T18:00:00Z");
    assert.equal(ago("2026-12-07T17:59:50Z", now), "just now");
    assert.equal(ago("2026-12-07T17:58:00Z", now), "2 min ago");
    assert.equal(ago("2026-12-07T15:00:00Z", now), "3 h ago");
    assert.equal(ago("2026-12-01T18:00:00Z", now), "6 d ago");
    assert.equal(ago(null, now), "unavailable");
  });

  void it("the time under a platform is when its price was read or captured", () => {
    const now = Date.parse("2026-12-07T18:00:00Z");
    assert.equal(priceTimeLabel(market({}), now), "price read 2 min ago");
    assert.equal(
      priceTimeLabel(market({ priceAsOfBasis: "capture", priceAsOf: "2026-12-07T15:00:00Z" }), now),
      "price captured 3 h ago",
    );
    assert.equal(priceTimeLabel(market({ priceAsOf: null }), now), "price read: time unavailable");
  });

  void it("the fee's source is the document its rates came from, shown with its path", () => {
    const kalshi = {
      rule: "r",
      sources: [
        "https://api.elections.kalshi.com/trade-api/v2/series/KXNFLGAME",
        "https://docs.kalshi.com/api-reference/market/get-series",
        "https://kalshi.com/docs/kalshi-fee-schedule.pdf",
      ],
      scheduleVersion: 1,
      ratesConfirmed: false,
      rateSource: "https://kalshi.com/docs/kalshi-fee-schedule.pdf",
      caveat: "c",
    };
    assert.deepEqual(feeSourceLinks(kalshi), [
      {
        href: "https://kalshi.com/docs/kalshi-fee-schedule.pdf",
        text: "kalshi.com/docs/kalshi-fee-schedule.pdf",
      },
    ]);
    // No document named: the first two web sources, by host.
    assert.deepEqual(
      feeSourceLinks({ ...kalshi, rateSource: null }).map((s) => s.text),
      ["api.elections.kalshi.com", "docs.kalshi.com"],
    );
    assert.deepEqual(feeSourceLinks({ ...kalshi, rateSource: null, sources: ["the pool"] }), []);
  });

  void it("a link to a list of games is not called a link to the market", () => {
    assert.equal(marketLinkLabel(market({})), "Kalshi's NFL games");
    assert.equal(
      marketLinkLabel(market({ label: "Polymarket", urlKind: "market" })),
      "Open on Polymarket",
    );
  });
});

const SERIES: PlatformSeries[] = [
  {
    platform: "mantua",
    label: "Mantua",
    status: "ok",
    basis: "",
    source: "",
    points: [
      { t: "2026-12-07T10:00:00.000Z", price: 0.6 },
      { t: "2026-12-07T12:00:00.000Z", price: 0.62 },
    ],
  },
  {
    platform: "polymarket",
    label: "Polymarket",
    status: "ok",
    basis: "",
    source: "",
    points: [{ t: "2026-12-07T11:00:00.000Z", price: 0.61 }],
  },
  { platform: "kalshi", label: "Kalshi", status: "no_market", note: "none" },
];

void describe("the overlay chart", () => {
  void it("one time axis and one price axis across platforms; missing ones are not drawn", () => {
    const g = chartGeometry(SERIES, 600, 200);
    assert.ok(g);
    assert.deepEqual(
      g.lines.map((l) => l.platform),
      ["mantua", "polymarket"],
    );
    assert.equal(g.t0, Date.parse("2026-12-07T10:00:00.000Z"));
    assert.equal(g.t1, Date.parse("2026-12-07T12:00:00.000Z"));
    // 0.60 to 0.62 padded to at least four cents: 0.59 to 0.63.
    assert.deepEqual([g.lo, g.hi], [0.59, 0.63]);
    assert.equal(g.lines[0]?.path, "0.0,150.0 600.0,50.0");
    assert.equal(g.lines[0]?.dot, null);
    // A lone point is a dot at its own time.
    assert.deepEqual(g.lines[1]?.dot, { x: 300, y: 100 });
    assert.equal(g.lines[0]?.last.price, 0.62);
  });

  void it("no points anywhere is no chart", () => {
    assert.equal(chartGeometry([SERIES[2]], 600, 200), null);
  });

  void it("hover reads each platform's latest price at or before the cursor", () => {
    const g = chartGeometry(SERIES, 600, 200);
    assert.ok(g);
    assert.deepEqual(
      valuesAt(g, Date.parse("2026-12-07T10:30:00.000Z")).map((v) => v.price),
      [0.6, null],
    );
    assert.deepEqual(
      valuesAt(g, Date.parse("2026-12-07T12:00:00.000Z")).map((v) => v.price),
      [0.62, 0.61],
    );
  });
});
