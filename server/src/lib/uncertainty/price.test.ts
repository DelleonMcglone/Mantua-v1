import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bucketOf, priceRisk } from "./price.ts";

const H = 60_000;

void describe("price risk from stored top of book (Task 015)", () => {
  void it("a steady book has no spread; a moving one has the size of its moves", () => {
    const steady = [
      { t: 0, bid: 0.5, ask: 0.51 },
      { t: 10 * H, bid: 0.5, ask: 0.51 },
    ];
    const moving = Array.from({ length: 11 }, (_, i) => ({
      t: i * H,
      bid: 0.49,
      ask: i % 2 ? 0.52 : 0.51,
    }));
    assert.deepEqual(priceRisk([steady], H).tight, { sd: 0, pairs: 10, mean: 0 });
    const r = priceRisk([moving], H).medium;
    assert.equal(r.pairs, 10);
    assert.ok(Math.abs(r.sd - 0.01) < 1e-9);
  });
  void it("buckets by the spread at the start of each step; a one-sided book is wide", () => {
    assert.deepEqual(
      [bucketOf(0.01), bucketOf(0.02), bucketOf(0.05), bucketOf(null)],
      ["tight", "medium", "wide", "wide"],
    );
  });
  void it("the last stored change at or before each grid point is the price there", () => {
    const rows = [
      { t: 0, bid: 0.4, ask: 0.45 },
      { t: 30_000, bid: 0.4, ask: 0.47 },
      { t: 2 * H, bid: 0.4, ask: 0.47 },
    ];
    assert.deepEqual(priceRisk([rows], H).wide.pairs, 2);
    assert.ok(Math.abs(priceRisk([rows], H).wide.sd - Math.sqrt(0.02 ** 2 / 2)) < 1e-9);
  });
});
