import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { quoteStability, resilience } from "./reliability.ts";

const S = 1000;
const top = (t: number, ask: number | null, askSize: number | null) => ({ t, ask, askSize });
const trade = (t: number, size = 100) => ({ t, price: 0.5, size });

void describe("resilience after trades (Task 017, synthetic histories)", () => {
  void it("a book that refills in 20 seconds: recovery time 20 s, all of the taken depth back", () => {
    const tops = [top(0, 0.5, 500), top(10 * S, 0.5, 100), top(30 * S, 0.5, 500)];
    assert.deepEqual(resilience(tops, [trade(10 * S, 400)]), {
      events: 1,
      medianRecoveryMs: 20 * S,
      recoveredWithinWindow: 1,
      refillShare: 1,
    });
  });
  void it("a book that never refills: no recovery time, none of the depth back", () => {
    const tops = [top(0, 0.5, 500), top(10 * S, 0.5, 100), top(400 * S, 0.5, 100)];
    assert.deepEqual(resilience(tops, [trade(10 * S, 400)]), {
      events: 1,
      medianRecoveryMs: null,
      recoveredWithinWindow: 0,
      refillShare: 0,
    });
  });
  void it("a half refill, and a level taken out entirely (the best ask moves up)", () => {
    const half = [top(0, 0.5, 500), top(10 * S, 0.5, 100), top(40 * S, 0.5, 300)];
    assert.equal(resilience(half, [trade(10 * S, 400)]).refillShare, 0.5);
    const cleared = [top(0, 0.5, 500), top(10 * S, 0.52, 800), top(50 * S, 0.5, 450)];
    assert.deepEqual(resilience(cleared, [trade(10 * S, 500)]), {
      events: 1,
      medianRecoveryMs: 40 * S,
      recoveredWithinWindow: 1,
      refillShare: 0.9,
    });
  });
  void it("a size drop with no trade is a cancellation, not a resilience event", () => {
    assert.equal(resilience([top(0, 0.5, 500), top(10 * S, 0.5, 100)], []).events, 0);
  });
});

void describe("quote stability", () => {
  void it("depth that appears and is withdrawn within 30 seconds without a trade is fragile", () => {
    const flicker = [top(0, 0.5, 100), top(10 * S, 0.5, 600), top(20 * S, 0.5, 100)];
    assert.deepEqual(quoteStability(flicker, []), {
      appearances: 1,
      fragileShare: 1,
      trades: 0,
      pulledBeforeTrade: null,
    });
  });
  void it("depth that stays, or that leaves because it traded, is not fragile", () => {
    const stays = [top(0, 0.5, 100), top(10 * S, 0.5, 600), top(100 * S, 0.5, 600)];
    assert.equal(quoteStability(stays, []).fragileShare, 0);
    const traded = [top(0, 0.5, 100), top(10 * S, 0.5, 600), top(20 * S, 0.5, 100)];
    assert.equal(quoteStability(traded, [trade(20 * S, 500)]).fragileShare, 0);
  });
  void it("a better ask that vanishes counts too; half of two appearances fragile is 0.5", () => {
    const tops = [
      top(0, 0.5, 100),
      top(10 * S, 0.49, 200),
      top(15 * S, 0.5, 100),
      top(100 * S, 0.5, 400),
      top(200 * S, 0.5, 400),
    ];
    assert.deepEqual(
      [quoteStability(tops, []).appearances, quoteStability(tops, []).fragileShare],
      [2, 0.5],
    );
  });
  void it("size pulled a few seconds before a trade", () => {
    const tops = [top(0, 0.5, 500), top(7 * S, 0.5, 100), top(10 * S, 0.5, 50)];
    assert.equal(quoteStability(tops, [trade(10 * S, 50)]).pulledBeforeTrade, 1);
    assert.equal(
      quoteStability([top(0, 0.5, 500), top(10 * S, 0.5, 450)], [trade(10 * S, 50)])
        .pulledBeforeTrade,
      0,
    );
  });
});
