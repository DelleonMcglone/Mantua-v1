import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { quoteStability, resilience } from "./reliability.ts";

const S = 1000;
const END = 10_000 * S;
const top = (t: number, ask: number | null, askSize: number | null) => ({ t, ask, askSize });
const trade = (t: number, size = 100, price = 0.5) => ({ t, price, size });

void describe("resilience after trades (Task 017, synthetic histories)", () => {
  void it("a book that refills in 20 seconds: recovery time 20 s, all of the taken depth back", () => {
    const tops = [top(0, 0.5, 500), top(10 * S, 0.5, 100), top(30 * S, 0.5, 500)];
    assert.deepEqual(resilience(tops, [trade(10 * S, 400)], END), {
      events: 1,
      dentedEvents: 1,
      medianRecoveryMs: 20 * S,
      recoveredWithinWindow: 1,
      refillShare: 1,
    });
  });
  void it("a book that never refills: no recovery time, none of the depth back", () => {
    const tops = [top(0, 0.5, 500), top(10 * S, 0.5, 100), top(400 * S, 0.5, 100)];
    assert.deepEqual(resilience(tops, [trade(10 * S, 400)], END), {
      events: 1,
      dentedEvents: 1,
      medianRecoveryMs: null,
      recoveredWithinWindow: 0,
      refillShare: 0,
    });
  });
  void it("a half refill, and a level taken out entirely (the best ask moves up)", () => {
    const half = [top(0, 0.5, 500), top(10 * S, 0.5, 100), top(40 * S, 0.5, 300)];
    assert.equal(resilience(half, [trade(10 * S, 400)], END).refillShare, 0.5);
    const cleared = [top(0, 0.5, 500), top(10 * S, 0.52, 800), top(50 * S, 0.5, 450)];
    assert.deepEqual(resilience(cleared, [trade(10 * S, 500)], END), {
      events: 1,
      dentedEvents: 1,
      medianRecoveryMs: 40 * S,
      recoveredWithinWindow: 1,
      refillShare: 0.9,
    });
  });
  void it("a size drop with no trade is a cancellation, not a resilience event", () => {
    assert.equal(resilience([top(0, 0.5, 500), top(10 * S, 0.5, 100)], [], END).events, 0);
  });
  void it("quote churn around one trade is one event, sized by the trade, judged at the window's end", () => {
    // one 50-contract buy; the maker also cancels and replaces 400 around it, several times
    const tops = [
      top(0, 0.5, 500),
      top(9.5 * S, 0.5, 100),
      top(9.8 * S, 0.5, 500),
      top(10 * S, 0.5, 450),
      top(10.4 * S, 0.5, 50),
      top(10.9 * S, 0.5, 450),
      top(60 * S, 0.5, 450),
    ];
    const r = resilience(tops, [trade(10 * S, 50)], END);
    // depth settles at 450: none of the 50 taken came back; 50 of 500 never dented the level, so no recovery is claimed
    assert.deepEqual(r, {
      events: 1,
      dentedEvents: 0,
      medianRecoveryMs: null,
      recoveredWithinWindow: null,
      refillShare: 0,
    });
  });
  void it("a sell (a trade under the best ask) takes bids, not ask depth; a window past the data's end is not counted", () => {
    const tops = [top(0, 0.5, 500), top(10 * S, 0.5, 100)];
    assert.equal(resilience(tops, [trade(10 * S, 400, 0.48)], END).events, 0);
    assert.equal(resilience(tops, [trade(10 * S, 400)], 60 * S).events, 0);
  });
});

void describe("quote stability", () => {
  void it("depth that appears and is gone 30 seconds later without a trade is fragile", () => {
    const flicker = [top(0, 0.5, 100), top(10 * S, 0.5, 600), top(20 * S, 0.5, 100)];
    assert.deepEqual(quoteStability(flicker, [], END), {
      appearances: 1,
      fragileShare: 1,
      trades: 0,
      pulledBeforeTrade: null,
    });
  });
  void it("depth that stays, or that leaves because it was bought, is not fragile", () => {
    const stays = [top(0, 0.5, 100), top(10 * S, 0.5, 600), top(100 * S, 0.5, 600)];
    assert.equal(quoteStability(stays, [], END).fragileShare, 0);
    const traded = [top(0, 0.5, 100), top(10 * S, 0.5, 600), top(20 * S, 0.5, 100)];
    assert.equal(quoteStability(traded, [trade(20 * S, 500)], END).fragileShare, 0);
  });
  void it("a quote cancelled and replaced within a second is still there: not fragile", () => {
    const churn = [
      top(0, 0.5, 100),
      top(10 * S, 0.5, 600),
      top(10.3 * S, 0.5, 100),
      top(10.6 * S, 0.5, 600),
      top(100 * S, 0.5, 600),
    ];
    assert.deepEqual(
      [quoteStability(churn, [], END).appearances, quoteStability(churn, [], END).fragileShare],
      [2, 0],
    );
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
      [quoteStability(tops, [], END).appearances, quoteStability(tops, [], END).fragileShare],
      [2, 0.5],
    );
  });
  void it("an appearance whose 30-second window runs past the data's end is not counted", () => {
    const tops = [top(0, 0.5, 100), top(10 * S, 0.5, 600)];
    assert.deepEqual(
      [quoteStability(tops, [], 20 * S).appearances, quoteStability(tops, [], 20 * S).fragileShare],
      [0, null],
    );
  });
  void it("size pulled a few seconds before a trade", () => {
    const tops = [top(0, 0.5, 500), top(7 * S, 0.5, 100), top(10 * S, 0.5, 50)];
    assert.equal(quoteStability(tops, [trade(10 * S, 50)], END).pulledBeforeTrade, 1);
    assert.equal(
      quoteStability([top(0, 0.5, 500), top(10 * S, 0.5, 450)], [trade(10 * S, 50)], END)
        .pulledBeforeTrade,
      0,
    );
  });
});

void describe("by liquidity level", () => {
  const sized = (t: number, bid: number, ask: number, askSize: number) => ({
    t,
    bid,
    ask,
    askSize,
  });
  const tight = (s: { bid?: number | null; ask: number | null }) =>
    s.ask !== null && (s.bid ?? 0) >= s.ask - 0.011;
  void it("an event belongs to the level of the book it happened on: fragile on wide books, solid on tight ones", () => {
    // a wide book (10¢ spread) whose new depth vanishes, then a tight book (1¢) whose new depth stays
    const tops = [
      sized(0, 0.4, 0.5, 100),
      sized(10 * S, 0.4, 0.5, 600),
      sized(20 * S, 0.4, 0.5, 100),
      sized(100 * S, 0.49, 0.5, 100),
      sized(110 * S, 0.49, 0.5, 600),
      sized(300 * S, 0.49, 0.5, 600),
    ];
    assert.deepEqual(
      [quoteStability(tops, [], END).appearances, quoteStability(tops, [], END).fragileShare],
      [2, 0.5],
    );
    assert.deepEqual(
      [
        quoteStability(tops, [], END, tight).appearances,
        quoteStability(tops, [], END, tight).fragileShare,
      ],
      [1, 0],
    );
    assert.equal(quoteStability(tops, [], END, (x) => !tight(x)).fragileShare, 1);
  });
  void it("a buy is counted at the level of the book before it", () => {
    const tops = [
      sized(0, 0.49, 0.5, 500),
      sized(10 * S, 0.49, 0.5, 100),
      sized(30 * S, 0.49, 0.5, 500),
    ];
    assert.equal(resilience(tops, [trade(10 * S, 400)], END, tight).events, 1);
    assert.equal(resilience(tops, [trade(10 * S, 400)], END, (x) => !tight(x)).events, 0);
  });
});
