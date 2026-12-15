import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CSV_HEADER,
  normaliseKalshiCandles,
  normaliseMantuaPrices,
  normalisePolymarketHistory,
  seriesSummary,
  seriesToCsv,
  tidySeries,
} from "./series.ts";
import type { PlatformSeries } from "./types.ts";

void describe("price history in one shape", () => {
  void it("Polymarket: unix seconds and p become ISO and price, oldest first", () => {
    const pts = normalisePolymarketHistory({
      history: [
        { t: 1796076025, p: 0.42 },
        { t: 1796072431, p: 0.44 },
        { t: "bad", p: 0.5 },
        { t: 1796079616, p: 1.2 },
      ],
    });
    assert.deepEqual(pts, [
      { t: "2026-11-30T21:00:31.000Z", price: 0.44 },
      { t: "2026-11-30T22:00:25.000Z", price: 0.42 },
    ]);
    assert.deepEqual(normalisePolymarketHistory({ nope: true }), []);
    assert.deepEqual(normalisePolymarketHistory(null), []);
  });

  void it("Kalshi: last trade of the hour, else a tight book's mid, else nothing", () => {
    const pts = normaliseKalshiCandles({
      candlesticks: [
        {
          end_period_ts: 1796414400,
          price: { close_dollars: "0.2800" },
          yes_bid: { close_dollars: "0.2700" },
          yes_ask: { close_dollars: "0.2900" },
        },
        {
          // No trade this hour: the mid of 0.27 / 0.28.
          end_period_ts: 1796418000,
          price: { previous_dollars: "0.2800" },
          yes_bid: { close_dollars: "0.2700" },
          yes_ask: { close_dollars: "0.2800" },
        },
        {
          // No trade and a placeholder book: not a price.
          end_period_ts: 1796421600,
          price: {},
          yes_bid: { close_dollars: "0.0100" },
          yes_ask: { close_dollars: "0.9900" },
        },
      ],
    });
    assert.deepEqual(pts, [
      { t: "2026-12-04T20:00:00.000Z", price: 0.28 },
      { t: "2026-12-04T21:00:00.000Z", price: 0.275 },
    ]);
  });

  void it("Mantua: stored captures, newest first in, oldest first out", () => {
    const pts = normaliseMantuaPrices([
      { impliedProbability: "0.61", capturedAt: new Date("2026-12-07T12:00:00Z") },
      { impliedProbability: "0.6", capturedAt: new Date("2026-12-07T11:00:00Z") },
      { impliedProbability: "not a number", capturedAt: new Date("2026-12-07T10:00:00Z") },
    ]);
    assert.deepEqual(pts, [
      { t: "2026-12-07T11:00:00.000Z", price: 0.6 },
      { t: "2026-12-07T12:00:00.000Z", price: 0.61 },
    ]);
  });

  void it("one instant read twice keeps the later reading", () => {
    assert.deepEqual(
      tidySeries([
        { ms: 1000, price: 0.4 },
        { ms: 1000, price: 0.5 },
      ]),
      [{ t: "1970-01-01T00:00:01.000Z", price: 0.5 }],
    );
  });
});

const SERIES: PlatformSeries[] = [
  {
    platform: "mantua",
    label: "Mantua",
    status: "ok",
    basis: "pool",
    source: "Mantua",
    points: [{ t: "2026-12-07T11:00:00.000Z", price: 0.6 }],
  },
  {
    platform: "polymarket",
    label: "Polymarket",
    status: "ok",
    basis: "hourly",
    source: "Polymarket",
    points: [
      { t: "2026-12-07T10:00:00.000Z", price: 0.59 },
      { t: "2026-12-07T11:00:00.000Z", price: 0.61 },
    ],
  },
  { platform: "kalshi", label: "Kalshi", status: "no_market", note: "No market found." },
];

void describe("CSV export", () => {
  void it("one long table, by time then platform; a platform without a series adds no rows", () => {
    assert.equal(
      seriesToCsv("Chicago Bears", SERIES),
      [
        CSV_HEADER,
        "2026-12-07T10:00:00.000Z,polymarket,Chicago Bears,0.59",
        "2026-12-07T11:00:00.000Z,mantua,Chicago Bears,0.6",
        "2026-12-07T11:00:00.000Z,polymarket,Chicago Bears,0.61",
        "",
      ].join("\n"),
    );
  });

  void it("a team name cannot break a column or start a formula", () => {
    const csv = seriesToCsv('=SUM(A1), "Bears"', SERIES.slice(0, 1));
    assert.equal(csv.split("\n")[1], '2026-12-07T11:00:00.000Z,mantua,"SUM(A1), ""Bears""",0.6');
  });

  void it("a summary carries the range, not every point", () => {
    assert.deepEqual(seriesSummary(SERIES[1]), {
      platform: "polymarket",
      label: "Polymarket",
      status: "ok",
      points: 2,
      basis: "hourly",
      from: "2026-12-07T10:00:00.000Z",
      to: "2026-12-07T11:00:00.000Z",
      firstPrice: 0.59,
      lastPrice: 0.61,
      low: 0.59,
      high: 0.61,
    });
    assert.equal(seriesSummary(SERIES[2])["status"], "no_market");
  });
});

void describe("Polymarket's data API history (the CLOB endpoint was retired)", () => {
  void it("reads `data: [{timestamp, price}]` as it reads the old `history: [{t, p}]`", () => {
    const now = normalisePolymarketHistory({
      data: [
        { timestamp: 1796101200, price: 0.49, resolution_seconds: 3600 },
        { timestamp: 1796104800, price: 0.665, resolution_seconds: 3600 },
      ],
      pagination: { has_more: false },
    });
    const old = normalisePolymarketHistory({
      history: [
        { t: 1796101200, p: 0.49 },
        { t: 1796104800, p: 0.665 },
      ],
    });
    assert.deepEqual(now, old);
    assert.equal(now.length, 2);
    assert.deepEqual(normalisePolymarketHistory({ error: "retired" }), []);
  });
});
