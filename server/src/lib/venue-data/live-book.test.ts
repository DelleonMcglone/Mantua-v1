import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { VenueEvent } from "./adapter.ts";
import { makeBook } from "./book.ts";
import { emptyLive, isStale, markDisconnected, step, type LiveBook } from "./live-book.ts";
import { level } from "./units.ts";

const C = "tok";
const T0 = 1_795_000_000_000;
const L = (p: string, s: string) => {
  const x = level(p, s);
  if (!x) throw new Error("bad");
  return x;
};
const book = (ts: number, bid = "0.40", ask = "0.42"): VenueEvent => ({
  type: "book",
  snapshot: {
    venue: "polymarket",
    marketId: "m",
    contractId: C,
    book: makeBook([L(bid, "5")], [L(ask, "3")]),
    venueTs: ts,
    receivedAt: ts + 50,
    seq: null,
    hash: "h",
    tickSize: 0.01,
    lastTrade: null,
  },
});
const lvl = (
  ts: number,
  side: "bid" | "ask",
  p: string,
  s: string,
  eb: number | null = null,
  ea: number | null = null,
): VenueEvent => ({
  type: "level",
  contractId: C,
  side,
  price: Number(p),
  native: p,
  sizeContracts: Number(s),
  venueTs: ts,
  receivedAt: ts + 50,
  expectBestBid: eb,
  expectBestAsk: ea,
});
const run = (events: VenueEvent[], from: LiveBook = emptyLive(C)) => {
  let s = from;
  const outs = [];
  for (const e of events) {
    const r = step(s, e);
    s = r.state;
    outs.push(...r.outputs);
  }
  return { s, outs };
};

void describe("live book (Task 012) — snapshot then deltas", () => {
  void it("a level before any book asks for a resync and is not applied", () => {
    const { s, outs } = run([lvl(T0, "bid", "0.41", "1")]);
    assert.equal(s.resync, "no_book");
    assert.deepEqual(outs, [{ type: "resync", contractId: C, reason: "no_book" }]);
  });
  void it("book, then a better bid: one top change each, with venue and received times", () => {
    const { s, outs } = run([book(T0), lvl(T0 + 10, "bid", "0.41", "2", 0.41, 0.42)]);
    assert.equal(s.top?.bestBid, 0.41);
    assert.deepEqual(
      outs.map((o) => (o.type === "top" ? [o.top.bestBid, o.venueTs, o.receivedAt] : o.type)),
      [
        [0.4, T0, T0 + 50],
        [0.41, T0 + 10, T0 + 60],
      ],
    );
  });
  void it("a change below the top updates the book but records no top change", () => {
    const { s, outs } = run([book(T0), lvl(T0 + 10, "bid", "0.30", "9")]);
    assert.equal(s.snapshot?.book.bids.length, 2);
    assert.equal(outs.filter((o) => o.type === "top").length, 1);
  });
});

void describe("live book — trades, settlement, staleness", () => {
  void it("trades and settlement are kept with their times", () => {
    const { s } = run([
      book(T0),
      {
        type: "trade",
        contractId: C,
        price: 0.41,
        native: "0.41",
        sizeContracts: 3,
        venueTs: T0 + 7,
        receivedAt: T0 + 8,
      },
      { type: "settled", contractId: C, result: "yes", venueTs: T0 + 9, receivedAt: T0 + 9 },
    ]);
    assert.deepEqual(s.lastTrade, {
      price: { prob: 0.41, native: "0.41", unit: "usd_per_share" },
      sizeContracts: 3,
      at: T0 + 7,
    });
    assert.equal(s.settled, "yes");
    assert.equal(s.status, "settled");
  });
  void it("stale when nothing confirmed the book within the threshold, when resyncing, or with no book", () => {
    const { s } = run([book(T0)]);
    assert.equal(isStale(s, T0 + 50 + 119_999, 120_000), false);
    assert.equal(isStale(s, T0 + 50 + 120_001, 120_000), true);
    assert.equal(isStale(emptyLive(C), T0, 120_000), true);
    assert.equal(isStale(markDisconnected(s), T0 + 60, 120_000), true);
  });
});
