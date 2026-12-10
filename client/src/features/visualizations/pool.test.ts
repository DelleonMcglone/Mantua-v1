/**
 * Task 118 — when a Mantua pool price is one a trade can fill at.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { poolLabel, poolPrice } from "./pool.ts";

void describe("poolPrice", () => {
  void it("is executable only when the pool is open and the price is recent", () => {
    const fresh = poolPrice({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 30 });
    assert.deepEqual(fresh, { bps: 6200, open: true, ageSeconds: 30, executable: true });
    assert.equal(
      poolPrice({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 900 })?.executable,
      true,
    );
    assert.equal(
      poolPrice({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 901 })?.executable,
      false,
    );
    assert.equal(
      poolPrice({ impliedProbabilityBps: 6200, state: "FROZEN", priceAgeSeconds: 5 })?.executable,
      false,
    );
    // An open pool that does not say how old its price is: shown, not called executable.
    assert.equal(poolPrice({ impliedProbabilityBps: 6200, state: "OPEN" })?.executable, false);
  });

  void it("is null without a price", () => {
    assert.equal(poolPrice(null), null);
    assert.equal(poolPrice({ state: "OPEN", impliedProbabilityBps: null }), null);
    assert.equal(poolPrice({ state: "OPEN", impliedProbabilityBps: 64_000 }), null);
  });
});

void describe("poolLabel", () => {
  void it("says why a price is not a tradable one", () => {
    const label = (m: unknown) => {
      const p = poolPrice(m);
      return p ? poolLabel(p) : null;
    };
    assert.equal(
      label({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 30 }),
      "Mantua market price",
    );
    assert.equal(
      label({ impliedProbabilityBps: 6200, state: "FROZEN" }),
      "Mantua market price (pool not open)",
    );
    assert.equal(
      label({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 1200 }),
      "Mantua market price (captured 20 min ago)",
    );
    assert.equal(
      label({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 18_000 }),
      "Mantua market price (captured 5 h ago)",
    );
    assert.equal(
      label({ impliedProbabilityBps: 6200, state: "OPEN" }),
      "Mantua market price (age not stated)",
    );
  });
});
