import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { micro, text } from "../pnl/dec.ts";
import { runEngine, type MarketEvent } from "./engine.ts";
import { bookAt, engine, order, T0, trade } from "./engine-fake.ts";
import type { EngineState } from "./state.ts";
import type { WorkingOrder } from "./types.ts";

const run = (s: EngineState, orders: WorkingOrder[], events: MarketEvent[], to = T0 + 600_000) => {
  runEngine(s, { orders, events, cancels: [], from: T0, to });
};
const fills = (s: EngineState) =>
  s.fills.map(
    (f) => `${f.orderId} ${text(f.quantity)}@${text(f.price)} ${f.rule} fee ${text(f.fee)}`,
  );
const states = (s: EngineState, id: string) =>
  s.transitions.filter((t) => t.orderId === id).map((t) => t.state);

describe("market orders walk the book as it stood after the latency", () => {
  it("fills level by level against the book at placement + 2 s, not the one seen at placement", () => {
    const s = engine();
    const o = order({ quantity: micro("150") });
    run(
      s,
      [o],
      [
        bookAt(T0, [["0.39", "500"]], [["0.40", "1000"]]),
        bookAt(
          T0 + 1000,
          [["0.49", "500"]],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
      ],
    );
    // 100 × 0.05 × 0.5 × 0.5 = 1.25; 50 × 0.05 × 0.52 × 0.48 = 0.624
    assert.deepEqual(fills(s), [
      `${o.id} 100.000000@0.500000 book_walk fee 1.250000`,
      `${o.id} 50.000000@0.520000 book_walk fee 0.624000`,
    ]);
    assert.equal(s.fills[0].at, T0 + 2000);
    assert.deepEqual(states(s, o.id), ["partially_filled", "filled"]);
    assert.equal(text(s.cash.get("a") ?? 0n), "9922.126000"); // 10000 − 50 − 26 − 1.874
  });
  it("an order larger than the whole book fills what is there and cancels the rest", () => {
    const s = engine();
    const o = order({ quantity: micro("300") });
    run(
      s,
      [o],
      [
        bookAt(
          T0,
          [],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
      ],
    );
    assert.equal(text(o.filled), "200.000000");
    assert.deepEqual(states(s, o.id), ["partially_filled", "partially_filled", "cancelled"]);
  });
  it("FOK fills nothing when the book cannot fill all of it", () => {
    const s = engine();
    const o = order({ quantity: micro("300"), tif: "FOK" });
    run(
      s,
      [o],
      [
        bookAt(
          T0,
          [],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
      ],
    );
    assert.equal(s.fills.length, 0);
    assert.deepEqual(states(s, o.id), ["cancelled"]);
  });
  it("is capped by paper cash after the fee, in hundredths of a contract", () => {
    const s = engine({ a: "30" });
    const o = order({ quantity: micro("100") });
    run(s, [o], [bookAt(T0, [], [["0.50", "1000"]])]);
    // q × (0.5 + 0.05 × 0.25) ≤ 30 → 58.53; cost 29.265 + fee 0.73163
    assert.equal(text(o.filled), "58.530000");
    assert.ok((s.cash.get("a") ?? -1n) >= 0n);
  });
  it("a sell walks the bids and cannot sell more than is held", () => {
    const s = engine({ a: "0" }, { a: "40" });
    const o = order({ side: "sell", quantity: micro("100") });
    run(s, [o], [bookAt(T0, [["0.60", "100"]], [["0.62", "100"]])]);
    assert.equal(text(o.filled), "40.000000");
    assert.equal(text(s.fills[0].price), "0.600000");
  });
});
describe("limit orders", () => {
  it("a crossing limit fills like a market order up to its price; GTC rests the rest", () => {
    const s = engine();
    const o = order({
      kind: "limit",
      limitPrice: micro("0.51"),
      tif: "GTC",
      quantity: micro("150"),
    });
    run(
      s,
      [o],
      [
        bookAt(
          T0,
          [["0.51", "70"]],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
      ],
    );
    assert.equal(text(o.filled), "100.000000");
    assert.equal(o.state, "partially_filled");
    assert.equal(text(o.queueAhead ?? -1n), "70.000000");
  });
  it("IOC cancels what does not cross", () => {
    const s = engine();
    const o = order({
      kind: "limit",
      limitPrice: micro("0.51"),
      tif: "IOC",
      quantity: micro("150"),
    });
    run(
      s,
      [o],
      [
        bookAt(
          T0,
          [],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
      ],
    );
    assert.deepEqual(states(s, o.id), ["partially_filled", "cancelled"]);
  });
  it("a resting order never fills on a touch; at the limit it fills a share; through it fills the trade", () => {
    const s = engine();
    const o = order({
      kind: "limit",
      limitPrice: micro("0.48"),
      tif: "GTC",
      quantity: micro("100"),
    });
    run(
      s,
      [o],
      [
        bookAt(T0, [["0.47", "50"]], [["0.50", "100"]]),
        bookAt(T0 + 10_000, [["0.47", "50"]], [["0.48", "300"]]), // touch: no fill
        trade(T0 + 20_000, 1, "0.48", "100"), // at the limit: 10% of 100
        trade(T0 + 30_000, 2, "0.47", "30"), // through: all 30
        bookAt(T0 + 40_000, [["0.46", "50"]], [["0.47", "500"]]), // one tick past: the rest
      ],
    );
    assert.deepEqual(fills(s), [
      `${o.id} 10.000000@0.480000 at_limit_share fee 0.000000`,
      `${o.id} 30.000000@0.480000 trade_through fee 0.000000`,
      `${o.id} 60.000000@0.480000 price_past fee 0.000000`,
    ]);
  });
  it("a trade without a size fills nothing", () => {
    const s = engine();
    const o = order({ kind: "limit", limitPrice: micro("0.48"), tif: "GTC" });
    run(s, [o], [bookAt(T0, [], [["0.50", "100"]]), trade(T0 + 5000, 1, "0.40", null)]);
    assert.equal(s.fills.length, 0);
  });
  it("GTD expires at its time", () => {
    const s = engine();
    const o = order({
      kind: "limit",
      limitPrice: micro("0.48"),
      tif: "GTD",
      expiresAt: T0 + 60_000,
    });
    run(s, [o], [bookAt(T0, [], [["0.50", "100"]])]);
    assert.deepEqual(states(s, o.id), ["expired"]);
    assert.equal(s.transitions[0].at, T0 + 60_000);
  });
});

describe("a market buy spends at most what it reserved", () => {
  const moved = [bookAt(T0, [["0.58", "500"]], [["0.60", "1000"]])];
  it("fills what the reserve covers and cancels the rest", () => {
    const s = engine();
    const o = order({ quantity: micro("100"), budget: micro("51.25") });
    run(s, [o], moved);
    // 0.612 a contract with the fee: 83.74 contracts cost 51.24888
    assert.deepEqual(fills(s), [`${o.id} 83.740000@0.600000 book_walk fee 1.004880`]);
    assert.deepEqual(states(s, o.id), ["partially_filled", "cancelled"]);
  });
  it("FOK fills all within its reserve or nothing, and an unknown reserve fills nothing", () => {
    const s = engine();
    const all = order({ quantity: micro("100"), tif: "FOK", budget: micro("61.2") });
    const none = order({ quantity: micro("100"), tif: "FOK", budget: micro("61.19") });
    const unknown = order({ quantity: micro("100"), budget: null });
    run(s, [all, none, unknown], moved);
    assert.equal(s.fills.length, 1);
    assert.deepEqual(states(s, all.id), ["filled"]);
    assert.deepEqual([states(s, none.id), states(s, unknown.id)], [["cancelled"], ["cancelled"]]);
  });
});
