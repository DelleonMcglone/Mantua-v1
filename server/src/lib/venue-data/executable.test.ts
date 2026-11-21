import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeBook } from "./book.ts";
import { walkBook } from "./executable.ts";
import { level } from "./units.ts";

const L = (p: string, s: string) => {
  const x = level(p, s);
  if (!x) throw new Error("bad");
  return x;
};
// Hand-computed book: bids 0.40×5, 0.38×10; asks 0.42×3, 0.45×7. Mid 0.41.
const BOOK = makeBook([L("0.40", "5"), L("0.38", "10")], [L("0.42", "3"), L("0.45", "7")]);

void describe("walkBook (Task 012 executable price, hand-computed)", () => {
  void it("buy 5: 3 @ 0.42 + 2 @ 0.45 = $2.16, average 0.432, worst 0.45, impact +0.022", () => {
    const r = walkBook(BOOK, "buy", 5);
    assert.equal(r.filledContracts, 5);
    assert.equal(r.unfilledContracts, 0);
    assert.equal(r.complete, true);
    assert.equal(r.notionalUsd, 2.16);
    assert.equal(r.averagePrice, 0.432);
    assert.equal(r.worstPrice, 0.45);
    assert.equal(r.mid, 0.41);
    assert.equal(r.impactVsMid, 0.022);
    assert.deepEqual(r.fills, [
      { price: 0.42, native: "0.42", contracts: 3, usd: 1.26 },
      { price: 0.45, native: "0.45", contracts: 2, usd: 0.9 },
    ]);
  });
  void it("sell 8: 5 @ 0.40 + 3 @ 0.38 = $3.14, average 0.3925, impact +0.0175 (below mid)", () => {
    const r = walkBook(BOOK, "sell", 8);
    assert.equal(r.notionalUsd, 3.14);
    assert.equal(r.averagePrice, 0.3925);
    assert.equal(r.worstPrice, 0.38);
    assert.equal(r.impactVsMid, 0.0175);
  });
  void it("partial fill: buy 15 against 10 offered → 10 filled, 5 unfilled, average 0.441", () => {
    const r = walkBook(BOOK, "buy", 15);
    assert.equal(r.filledContracts, 10);
    assert.equal(r.unfilledContracts, 5);
    assert.equal(r.complete, false);
    assert.equal(r.notionalUsd, 4.41);
    assert.equal(r.averagePrice, 0.441);
    assert.equal(r.availableContracts, 10);
  });
  void it("inside the first level: buy 2 → 0.42 flat, impact 0.01", () => {
    const r = walkBook(BOOK, "buy", 2);
    assert.equal(r.averagePrice, 0.42);
    assert.equal(r.worstPrice, 0.42);
    assert.equal(r.impactVsMid, 0.01);
  });
});

void describe("walkBook — thin and empty books", () => {
  void it("an empty ask side fills nothing and returns no price", () => {
    const r = walkBook(makeBook([L("0.40", "5")], []), "buy", 1);
    assert.equal(r.filledContracts, 0);
    assert.equal(r.averagePrice, null);
    assert.equal(r.worstPrice, null);
    assert.equal(r.mid, null);
    assert.equal(r.impactVsMid, null);
  });
  void it("a one-level book with no other side has a price but no mid, so no impact", () => {
    const r = walkBook(makeBook([], [L("0.60", "4")]), "buy", 4);
    assert.equal(r.averagePrice, 0.6);
    assert.equal(r.impactVsMid, null);
  });
  void it("a size of zero or below is refused", () => {
    assert.throws(() => walkBook(BOOK, "buy", 0), /size/);
  });
});
