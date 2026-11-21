import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyLevel, makeBook, sameTop, topOfBook } from "./book.ts";
import { level, parseProb } from "./units.ts";

void describe("parseProb (Task 012 units)", () => {
  void it("reads the venue's decimal strings as probabilities", () => {
    assert.equal(parseProb("0.915"), 0.915);
    assert.equal(parseProb("1"), 1);
    assert.equal(parseProb("0"), 0);
  });
  void it("refuses anything outside [0, 1] or not a number", () => {
    assert.equal(parseProb("1.01"), null);
    assert.equal(parseProb("-0.01"), null);
    assert.equal(parseProb("abc"), null);
    assert.equal(parseProb(""), null);
  });
});

void describe("level (Task 012 units)", () => {
  void it("keeps the native price and sizes the level in contracts and dollars", () => {
    const l = level("0.40", "250");
    assert.deepEqual(l, {
      price: { prob: 0.4, native: "0.40", unit: "usd_per_share" },
      sizeContracts: 250,
      sizeUsd: 100,
    });
  });
  void it("returns null for a bad price or a negative size", () => {
    assert.equal(level("1.5", "10"), null);
    assert.equal(level("0.5", "-1"), null);
  });
});

const L = (p: string, s: string) => {
  const x = level(p, s);
  if (!x) throw new Error("bad level");
  return x;
};

void describe("makeBook / topOfBook (Task 012)", () => {
  void it("sorts bids high-to-low and asks low-to-high, dropping empty levels", () => {
    // Polymarket's REST order: bids ascending, asks descending (best last).
    const b = makeBook(
      [L("0.38", "10"), L("0.40", "5"), L("0.39", "0")],
      [L("0.45", "7"), L("0.42", "3")],
    );
    assert.deepEqual(
      b.bids.map((x) => x.price.native),
      ["0.40", "0.38"],
    );
    assert.deepEqual(
      b.asks.map((x) => x.price.native),
      ["0.42", "0.45"],
    );
  });
  void it("hand-computed top of book: bid 0.40, ask 0.42 → mid 0.41, spread 0.02", () => {
    const t = topOfBook(makeBook([L("0.40", "5")], [L("0.42", "3")]));
    assert.equal(t.bestBid, 0.4);
    assert.equal(t.bestAsk, 0.42);
    assert.equal(t.mid, 0.41);
    assert.equal(t.spread, 0.02);
    assert.equal(t.bidSizeContracts, 5);
    assert.equal(t.askSizeContracts, 3);
  });
  void it("an empty side leaves mid and spread null, never a made-up price", () => {
    const t = topOfBook(makeBook([L("0.40", "5")], []));
    assert.equal(t.bestBid, 0.4);
    assert.equal(t.bestAsk, null);
    assert.equal(t.mid, null);
    assert.equal(t.spread, null);
  });
});

void describe("applyLevel (Task 012)", () => {
  const base = makeBook([L("0.40", "5"), L("0.39", "8")], [L("0.42", "3")]);
  void it("replaces a level's size (the venue sends new aggregate size)", () => {
    const b = applyLevel(base, "bid", L("0.40", "12"));
    assert.equal(b.bids[0]?.sizeContracts, 12);
    assert.equal(b.bids.length, 2);
  });
  void it("size 0 removes the level", () => {
    const b = applyLevel(base, "bid", L("0.40", "0"));
    assert.deepEqual(
      b.bids.map((x) => x.price.native),
      ["0.39"],
    );
  });
  void it("inserts a new level in order without mutating the input", () => {
    const b = applyLevel(base, "ask", L("0.41", "2"));
    assert.deepEqual(
      b.asks.map((x) => x.price.native),
      ["0.41", "0.42"],
    );
    assert.equal(base.asks.length, 1);
  });
});

void describe("sameTop (Task 012: record only top-of-book changes)", () => {
  const t = topOfBook(makeBook([L("0.40", "5")], [L("0.42", "3")]));
  void it("nothing before is a change", () => {
    assert.equal(sameTop(null, t), false);
  });
  void it("a size change at the best level is a change; a deeper change is not", () => {
    const deeper = topOfBook(makeBook([L("0.40", "5"), L("0.30", "9")], [L("0.42", "3")]));
    const size = topOfBook(makeBook([L("0.40", "6")], [L("0.42", "3")]));
    assert.equal(sameTop(t, deeper), true);
    assert.equal(sameTop(t, size), false);
  });
});
