/**
 * Task 118 — the calculator's starting values: an executable price when
 * there is one, and a probability only when a model is served.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evAdapter } from "./adapter-ev.ts";
import { analysisResult } from "./fixtures.ts";
import type { EvSimulator } from "./visualization-types-p1.ts";

const ctx = { steps: [] };
const run = (over: Record<string, unknown> = {}) =>
  evAdapter(
    analysisResult({ bookLine: { impliedProbabilityBps: 6400 }, ...over }),
    ctx,
  ) as EvSimulator[];

void describe("evAdapter", () => {
  void it("seeds the open pool's price and the served model's probability", () => {
    const [v] = run();
    assert.equal(v.outcome, "Philadelphia Eagles");
    assert.deepEqual([v.price.bps, v.priceExecutable], [6200, true]);
    assert.equal(v.probability.bps, 6800);
    assert.match(v.probability.label, /v_adjustments.*an estimate/);
    assert.match(v.notes[0] ?? "", /before fees and slippage/);
    assert.match(v.notes[1] ?? "", /places no order/);
  });

  void it("seeds a stale pool price but does not call it executable", () => {
    const [v] = run({
      market: { impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 1200 },
    });
    assert.deepEqual([v.price.bps, v.priceExecutable], [6200, false]);
    assert.match(v.price.label, /captured 20 min ago/);
  });

  void it("falls back to the sportsbook line as a reference when the pool is not open", () => {
    const [v] = run({ market: { impliedProbabilityBps: 6200, state: "FROZEN" } });
    assert.deepEqual([v.price.bps, v.priceExecutable], [6400, false]);
    assert.match(v.price.label, /a reference, no trade fills at it/);
  });

  void it("never defaults a probability while the market consensus is served", () => {
    const [v] = run({ production: { source: "market consensus", model: null } });
    assert.equal(v.probability.bps, null);
    assert.match(v.probability.label, /no model probability: enter your own/);
  });

  void it("draws nothing without any price, for a live game, or for a bad result", () => {
    assert.deepEqual(run({ market: null, bookLine: null }), []);
    assert.deepEqual(run({ brief: { status: "live" } }), []);
    assert.deepEqual(evAdapter({ status: "not_found" }, ctx), []);
    assert.deepEqual(evAdapter(null, ctx), []);
  });
});
