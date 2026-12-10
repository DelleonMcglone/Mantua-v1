/**
 * Task 115 — the noise labels: small samples and intervals that hold the
 * no-difference value never get a direction word.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { labelFor, wilson, winsAboveMarket } from "./noise.ts";

void describe("wilson", () => {
  void it("matches the textbook interval for 7 of 10", () => {
    const w = wilson(7, 10);
    assert.ok(w);
    assert.equal(w.value, 0.7);
    assert.ok(Math.abs(w.lo - 0.3968) < 0.001, String(w.lo));
    assert.ok(Math.abs(w.hi - 0.8922) < 0.001, String(w.hi));
  });
  void it("is null with no trials", () => {
    assert.equal(wilson(0, 0), null);
  });
});

void describe("winsAboveMarket", () => {
  void it("sums result minus price and spreads it by the prices' own variance", () => {
    // Two coin flips won, one 80% favourite lost: +0.5 +0.5 −0.8 = 0.2.
    const w = winsAboveMarket([
      { p: 0.5, result: 1 },
      { p: 0.5, result: 1 },
      { p: 0.8, result: 0 },
    ]);
    assert.ok(w);
    assert.ok(Math.abs(w.value - 0.2) < 1e-9);
    const se = Math.sqrt(0.25 + 0.25 + 0.16);
    assert.ok(Math.abs(w.hi - (0.2 + 1.96 * se)) < 1e-9);
    assert.ok(Math.abs(w.lo - (0.2 - 1.96 * se)) < 1e-9);
  });
  void it("is null with no priced games", () => {
    assert.equal(winsAboveMarket([]), null);
  });
});

void describe("labelFor", () => {
  const words = { above: "above the market", below: "below the market" } as const;
  void it("refuses a verdict under the minimum", () => {
    assert.equal(labelFor({ value: 5, lo: 4, hi: 6 }, 0, 5, 6, words), "too few to judge");
  });
  void it("says within the noise when the interval holds the null", () => {
    assert.equal(labelFor({ value: 1, lo: -0.5, hi: 2 }, 0, 12, 6, words), "within the noise");
  });
  void it("names the direction only when the interval clears the null", () => {
    assert.equal(labelFor({ value: 3, lo: 0.4, hi: 5 }, 0, 12, 6, words), "above the market");
    assert.equal(labelFor({ value: -3, lo: -5, hi: -0.4 }, 0, 12, 6, words), "below the market");
  });
  void it("has no verdict without an interval", () => {
    assert.equal(labelFor(null, 0, 12, 6, words), "too few to judge");
  });
});
