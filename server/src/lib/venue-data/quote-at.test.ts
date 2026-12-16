import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeBook } from "./book.ts";
import type { BookLevel } from "./model.ts";
import { quoteAt, QUOTE_MAX_AGE_MS } from "./quote-at.ts";

const lvl = (p: number, n: number): BookLevel => ({
  price: { prob: p, native: String(p), unit: "usd_per_share" },
  sizeContracts: n,
  sizeUsd: p * n,
});
const book = makeBook(
  [lvl(0.48, 100), lvl(0.47, 50), lvl(0.43, 400)],
  [lvl(0.5, 80), lvl(0.52, 20), lvl(0.6, 1000)],
);
const fee = {
  formula: "shares*rate*p*(1-p)",
  takerRate: 0.05,
  exponent: 1,
  takerOnly: true,
  makerRate: 0,
  roundDecimals: 4,
  minFeeUsd: 0,
};

void describe("quote at forecast time (Track C2)", () => {
  void it("takes the last book at or before the time, with depth and fee", () => {
    const r = quoteAt(
      [
        { t: 1000, book },
        { t: 5000, book: makeBook([], []) },
      ],
      4000,
      fee,
    );
    assert.ok(r.status === "ok");
    assert.equal(r.quote.bookAt, 1000);
    assert.equal(r.quote.ageMs, 3000);
    assert.equal(r.quote.bestBid, 0.48);
    assert.equal(r.quote.bestAsk, 0.5);
    assert.deepEqual(r.quote.depth, [
      { band: 0.01, bid: 150, ask: 80 },
      { band: 0.02, bid: 150, ask: 100 },
      { band: 0.05, bid: 550, ask: 100 },
    ]);
    assert.equal(r.quote.takerFeeAtAsk, 0.0125);
  });

  void it("never looks ahead, and flags stale books", () => {
    assert.deepEqual(quoteAt([{ t: 1000, book }], 999, fee), { status: "no_book" });
    assert.deepEqual(quoteAt([{ t: 0, book }], QUOTE_MAX_AGE_MS + 1, null), {
      status: "stale",
      ageMs: QUOTE_MAX_AGE_MS + 1,
    });
  });

  void it("gives no fee without a schedule or an ask", () => {
    const r = quoteAt([{ t: 0, book: makeBook([lvl(0.4, 1)], []) }], 0, fee);
    assert.ok(r.status === "ok" && r.quote.takerFeeAtAsk === null && r.quote.spread === null);
  });
});
