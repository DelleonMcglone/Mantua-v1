/**
 * Task 116 — the guards reject what a chart must never draw.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { arr, bps, count, fraction, iso, num, ok, rec, str } from "./guards.ts";

void describe("guards", () => {
  void it("keeps probabilities inside their unit and drops the rest", () => {
    assert.equal(bps(6400), 6400);
    assert.equal(bps(0), 0);
    assert.equal(bps(10_001), null);
    assert.equal(bps(-1), null);
    assert.equal(bps("6400"), null);
    assert.equal(bps(Number.NaN), null);
    assert.equal(fraction(0.64), 0.64);
    // 64 is a percentage, not a fraction: it is refused, never rescaled.
    assert.equal(fraction(64), null);
  });

  void it("treats a missing value as null, never zero", () => {
    assert.equal(num(null), null);
    assert.equal(num(undefined), null);
    assert.equal(num(Infinity), null);
    assert.equal(num(0), 0);
    assert.equal(count(3), 3);
    assert.equal(count(2.5), null);
    assert.equal(str("  "), null);
    assert.equal(str(" KC "), "KC");
  });

  void it("accepts only objects, arrays and timestamps that are what they claim", () => {
    assert.equal(rec([1]), null);
    assert.equal(rec("x"), null);
    assert.deepEqual(arr("x"), []);
    assert.equal(iso("2026-12-10T02:00:00Z"), "2026-12-10T02:00:00Z");
    assert.equal(iso("yesterday"), null);
    assert.equal(ok({ status: "ok" }), true);
    assert.equal(ok({ status: "unavailable" }), false);
    assert.equal(ok(null), false);
  });
});
