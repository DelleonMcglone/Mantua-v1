import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseClobBook } from "./book.ts";

type Json = Record<string, unknown>;
const load = (): Json =>
  JSON.parse(
    readFileSync(new URL("../fixtures/polymarket/clob-book.json", import.meta.url), "utf8"),
  ) as Json;
const RECEIVED = 1_795_288_507_500;

void describe("parseClobBook (Task 012, Polymarket REST /book shape)", () => {
  const s = parseClobBook(load(), RECEIVED);
  void it("keeps ids, the venue's ms timestamp, our received time, the hash; no seq", () => {
    assert.ok(s);
    assert.equal(s.venue, "polymarket");
    assert.equal(s.marketId, "0xccc2fcd713ce8d1e293ebd7ab535f4dd7366e714146ee85f814afe52b9343151");
    assert.equal(s.venueTs, 1_795_288_507_287);
    assert.equal(s.receivedAt, RECEIVED);
    assert.equal(s.hash, "08fab9feb3fad281d06736320b04041116d02cbc");
    assert.equal(s.seq, null);
    assert.equal(s.tickSize, 0.01);
  });
  void it("re-sorts the venue's best-last order to best-first", () => {
    assert.ok(s);
    assert.deepEqual(
      s.book.bids.map((l) => l.price.native),
      ["0.89", "0.88", "0.01"],
    );
    assert.deepEqual(
      s.book.asks.map((l) => l.price.native),
      ["0.91", "0.92", "0.99"],
    );
    assert.equal(s.book.asks[0]?.sizeUsd, 91);
  });
  void it("drops REST last_trade_price: it has no trade time, and a price is never kept without one", () => {
    assert.ok(s);
    assert.equal(s.lastTrade, null);
  });
});

void describe("parseClobBook — refusals", () => {
  void it("no timestamp means no snapshot: a price without a time is never kept", () => {
    const b = load();
    delete b["timestamp"];
    assert.equal(parseClobBook(b, RECEIVED), null);
  });
  void it("a level with an out-of-range price rejects the whole book", () => {
    const b = load();
    (b["bids"] as Json[]).push({ price: "1.20", size: "5" });
    assert.equal(parseClobBook(b, RECEIVED), null);
  });
  void it("empty sides are a valid (empty) book, not a failure", () => {
    const b = load();
    b["bids"] = [];
    b["asks"] = [];
    const s = parseClobBook(b, RECEIVED);
    assert.ok(s);
    assert.equal(s.book.bids.length, 0);
    assert.equal(s.book.asks.length, 0);
  });
});
