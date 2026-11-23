import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { micro, text } from "../pnl/dec.ts";
import { runEngine, type MarketEvent } from "./engine.ts";
import { beat, bookAt, C, engine, order, T0, trade } from "./engine-fake.ts";
import type { EngineState } from "./state.ts";
import type { WorkingOrder } from "./types.ts";

const run = (s: EngineState, orders: WorkingOrder[], events: MarketEvent[], to = T0 + 600_000) => {
  runEngine(s, { orders, events, cancels: [], from: T0, to });
};
const states = (s: EngineState, id: string) =>
  s.transitions.filter((t) => t.orderId === id).map((t) => t.state);

describe("no look-ahead", () => {
  it("nothing stored after the run's end is used, and a later run picks up from where it stopped", () => {
    const s = engine();
    const o = order({});
    const events = [bookAt(T0, [], [["0.60", "100"]]), bookAt(T0 + 1500, [], [["0.50", "100"]])];
    runEngine(s, { orders: [o], events, cancels: [], from: T0, to: T0 + 1000 });
    assert.equal(s.fills.length, 0); // the cheaper book arrives after the run's end: not seen
    assert.equal(o.arrived, false);
    runEngine(s, {
      orders: [o],
      events: events.slice(1),
      cancels: [],
      from: T0 + 1000,
      to: T0 + 5000,
    });
    assert.equal(text(s.fills[0].price), "0.500000"); // the book stored at placement + latency
  });
});
describe("own impact", () => {
  it("two paper orders in different accounts cannot both take the same depth; it returns after the window", () => {
    const s = engine({ a: "10000", b: "10000", c: "10000" });
    const [x, y] = [order({}), order({ accountId: "b" })];
    const z = order({ accountId: "c", placedAt: T0 + 400_000 });
    run(
      s,
      [x, y, z],
      [
        bookAt(
          T0,
          [],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
        beat(T0 + 399_000),
      ],
    );
    assert.deepEqual(
      s.fills.map((f) => `${f.accountId} ${text(f.price)}`),
      ["a 0.500000", "b 0.520000", "c 0.500000"],
    );
  });
  it("one trade's volume is shared, not counted twice", () => {
    const s = engine({ a: "10000", b: "10000" });
    const lim = { kind: "limit" as const, limitPrice: micro("0.48"), tif: "GTC" as const };
    const [x, y] = [order(lim), order({ ...lim, accountId: "b" })];
    run(s, [x, y], [bookAt(T0, [], [["0.50", "100"]]), trade(T0 + 5000, 1, "0.47", "120")]);
    assert.deepEqual(
      s.fills.map((f) => text(f.quantity)),
      ["100.000000", "20.000000"],
    );
  });
});
describe("stale data, pauses, closes and settlement", () => {
  it("waits on a stale book and fills against the next current one", () => {
    const s = engine();
    s.heartbeat = { at: T0, staleContractIds: [C] };
    const o = order({});
    run(
      s,
      [o],
      [
        bookAt(T0, [], [["0.50", "100"]]),
        beat(T0 + 10_000),
        bookAt(T0 + 9000, [], [["0.55", "100"]]),
      ].sort((a, b) => a.at - b.at),
    );
    assert.equal(s.fills[0].at, T0 + 10_000);
    assert.equal(text(s.fills[0].price), "0.550000");
  });
  it("never fills against stale prices: cancelled when no current book comes within the wait", () => {
    const s = engine();
    s.heartbeat = { at: T0, staleContractIds: [C] };
    const o = order({});
    run(s, [o], [bookAt(T0, [], [["0.50", "100"]])]);
    assert.equal(s.fills.length, 0);
    assert.equal(s.transitions[0].state, "cancelled");
    assert.equal(s.transitions[0].at, T0 + 2000 + 60_000);
  });
  it("an order placed just before trading closes expires unfilled", () => {
    const s = engine();
    const o = order({});
    run(
      s,
      [o],
      [
        bookAt(T0, [], [["0.50", "100"]]),
        { kind: "status", at: T0 + 1000, contractId: C, status: "closed" },
      ],
    );
    assert.deepEqual(states(s, o.id), ["expired"]);
  });
  it("a paused market keeps a resting order unfilled until it reopens", () => {
    const s = engine();
    const o = order({
      kind: "limit",
      limitPrice: micro("0.48"),
      tif: "GTC",
      quantity: micro("10"),
    });
    run(
      s,
      [o],
      [
        bookAt(T0, [], [["0.50", "100"]]),
        { kind: "status", at: T0 + 5000, contractId: C, status: "paused" },
        trade(T0 + 6000, 1, "0.45", "50"),
        { kind: "status", at: T0 + 7000, contractId: C, status: "open" },
        trade(T0 + 8000, 2, "0.45", "50"),
      ],
    );
    assert.deepEqual(
      s.fills.map((f) => f.tradeId),
      [2],
    );
  });
  it("a settled or voided contract cancels its open orders", () => {
    const s = engine();
    const o = order({ kind: "limit", limitPrice: micro("0.48"), tif: "GTC" });
    run(
      s,
      [o],
      [
        bookAt(T0, [], [["0.50", "100"]]),
        { kind: "settlement", at: T0 + 5000, contractId: C, why: "contract voided" },
      ],
    );
    assert.deepEqual(
      s.transitions.map((t) => `${t.state}: ${t.reason}`),
      ["cancelled: contract voided"],
    );
  });
  it("prices at 99¢ fill with the fee at p(1 − p)", () => {
    const s = engine();
    const o = order({});
    run(s, [o], [bookAt(T0, [["0.98", "10"]], [["0.99", "100"]])]);
    assert.equal(text(s.fills[0].fee), "0.049500"); // 100 × 0.05 × 0.99 × 0.01
  });
});
