import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { micro } from "../pnl/dec.ts";
import { planReplay, type PlanReads } from "./replay-plan.ts";
import type { ReplayConfig } from "./replay-orders.ts";

const FROM = Date.parse("2026-11-16T00:00:00Z");
const TO = FROM + 7 * 86_400_000;
const MID = FROM + 3 * 86_400_000;
const c: ReplayConfig = {
  version: 1,
  seed: 7,
  lookbackDays: 7,
  orders: 200,
  maxContracts: 10,
  minBooks: 1,
  sizes: [10, 100],
  kinds: ["market", "limit_cross", "resting_at_bid", "resting_below_bid"],
  restingHoldMs: 3_600_000,
  startingCapital: "1000",
  strategy: "test",
};
const quote = { bid: micro("0.49"), ask: micro("0.51") };
const tick = micro("0.01");

/** Contract "late" has a spec from MID on; "never" has none; "early" has one all week. */
const reads = (seen: { id: string; at: number }[] = []): PlanReads => ({
  quote: () => Promise.resolve(quote),
  spec: (id, at) => {
    seen.push({ id, at });
    if (id === "never") return Promise.resolve(null);
    if (id === "late" && at < MID) return Promise.resolve(null);
    return Promise.resolve({ tickSize: tick });
  },
});

void describe("replay planning reads each order's spec as of its own time (Task 027, gate 029)", () => {
  void it("a contract whose spec arrives mid-window is replayed from that time on", async () => {
    const seen: { id: string; at: number }[] = [];
    const p = await planReplay(c, "acct", FROM, TO, ["late"], reads(seen));
    assert.ok(p.orders.length > 0, "orders after the spec arrived are planned");
    assert.ok(p.orders.every((o) => o.at >= MID));
    assert.ok(p.skipped.no_spec > 0, "orders before it are skipped as no_spec");
    assert.equal(p.orders.length + p.skipped.no_spec, c.orders);
    // the spec is read at each order's own time, never at the window's start
    assert.ok(seen.every((s) => s.at > FROM));
    assert.equal(new Set(seen.map((s) => s.at)).size, c.orders);
  });

  void it("a contract with no spec is skipped and counted, never silently dropped", async () => {
    const p = await planReplay(c, "acct", FROM, TO, ["early", "never"], reads());
    assert.ok(p.orders.length > 0);
    assert.ok(p.orders.every((o) => o.order.contractId === "early"));
    assert.ok(p.skipped.no_spec > 0);
    const total = Object.values(p.skipped).reduce((a, b) => a + b, 0);
    assert.equal(p.orders.length + total, c.orders, "every requested order is planned or counted");
  });

  void it("each other reason is counted under its own name", async () => {
    const r = (q: PlanReads["quote"], t: string | null): PlanReads => ({
      quote: q,
      spec: () => Promise.resolve({ tickSize: t === null ? null : micro(t) }),
    });
    const one = { ...c, orders: 8 };
    const none = await planReplay(
      one,
      "a",
      FROM,
      TO,
      ["x"],
      r(() => Promise.resolve(null), "0.01"),
    );
    assert.equal(none.skipped.no_book, 8);
    const side = await planReplay(
      one,
      "a",
      FROM,
      TO,
      ["x"],
      r(() => Promise.resolve({ bid: null, ask: quote.ask }), "0.01"),
    );
    assert.equal(side.skipped.one_sided_book, 8);
    const unk = await planReplay(
      one,
      "a",
      FROM,
      TO,
      ["x"],
      r(() => Promise.resolve(quote), null),
    );
    assert.equal(unk.skipped.tick_unknown, 8);
    const low = await planReplay(
      one,
      "a",
      FROM,
      TO,
      ["x"],
      r(() => Promise.resolve({ bid: micro("0.01"), ask: micro("0.02") }), "0.01"),
    );
    assert.equal(low.skipped.limit_below_tick, 2); // the two resting_below_bid orders
    assert.equal(low.orders.length, 6);
  });

  void it("the plan is deterministic and in time order; no contracts plans nothing", async () => {
    const a = await planReplay(c, "acct", FROM, TO, ["early", "late"], reads());
    const b = await planReplay(c, "acct", FROM, TO, ["early", "late"], reads());
    assert.deepEqual(a, b);
    assert.deepEqual(
      a.orders.map((o) => o.at),
      [...a.orders.map((o) => o.at)].sort((x, y) => x - y),
    );
    const empty = await planReplay(c, "acct", FROM, TO, [], reads());
    assert.equal(empty.orders.length, 0);
    assert.equal(empty.skipped.no_contracts, c.orders);
  });
});
