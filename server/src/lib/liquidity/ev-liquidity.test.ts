import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { costModel } from "../costs/model.ts";
import { fileVersions } from "../costs/schedule.ts";
import { evaluate } from "../ev/evaluate.ts";
import { AS_OF, inputs, samplesBetween } from "../ev/evaluate-fake.ts";
import { liquidityOf, SEARCH_DRAWS } from "./ev-liquidity.ts";

const costs = costModel(fileVersions);
const signal = (lo: number, hi: number) => ({
  source: "signal" as const,
  signal: "s",
  version: "1",
  pHome: (lo + hi) / 2,
  samples: samplesBetween(lo, hi),
  evidence: true,
  asOf: AS_OF - 1,
});
// the fake book: asks 0.42 × 3 and 0.45 × 7 (10 displayed), bid 0.40 × 5; minimum order 5
const run = (over: Parameters<typeof inputs>[0] = {}) => {
  const i = inputs({
    size: 5,
    costs,
    priceRisk: null,
    reliability: { fragileShare: 0, refillShare: 1 },
    ...over,
  });
  const r = evaluate(i);
  return { i, r, liq: liquidityOf(i, r) };
};

void describe("liquidity beside every EV result (Task 017)", () => {
  void it("a wide edge: the whole usable depth is capacity, central and conservative", () => {
    const { liq } = run({ probability: signal(0.6, 0.66) });
    assert.deepEqual(
      [liq?.displayedDepth, liq?.usableDepth, liq?.capacity.central, liq?.capacity.conservative],
      [10, 10, 10, 10],
    );
    assert.equal(liq?.basis, "after fees and execution costs");
  });
  void it("a narrow edge: conservative capacity is below central, and net EV at it is above zero at the low bound", () => {
    // payout ≈ 0.4535 central: after fees ≈ 0.012, net EV is positive only while the average fill stays under ≈ 0.441
    const { i, liq } = run({ probability: signal(0.44, 0.47) });
    assert.ok(liq);
    assert.ok(liq.capacity.conservative < liq.capacity.central && liq.capacity.central <= 10);
    const at = (size: number) => evaluate({ ...i, size, draws: SEARCH_DRAWS });
    const c = liq.capacity.central;
    const edge = at(c);
    assert.ok(edge.evaluable && edge.netEv && edge.netEv.perContract > 0);
    const beyond = c < 10 ? at(c + 1) : null;
    assert.ok(
      beyond === null || (beyond.evaluable && beyond.netEv && beyond.netEv.perContract <= 0),
    );
  });
  void it("no edge: capacity 0 on both, and the curve shows net EV below zero from the minimum order", () => {
    const { liq } = run({ probability: signal(0.3, 0.33) });
    assert.deepEqual(
      [liq?.capacity.central, liq?.capacity.conservative, liq?.capacity.netEvAtConservative],
      [0, 0, null],
    );
    assert.ok((liq?.curve.at(0)?.net ?? 0) < 0);
  });
  void it("unmeasured depth is counted at half: 10 displayed, 5 usable, and the label says why it is not deep", () => {
    const { liq } = run({
      probability: signal(0.6, 0.66),
      reliability: { fragileShare: null, refillShare: null },
    });
    assert.deepEqual(
      [liq?.usableDepth, liq?.capacity.central, liq?.depthDiscount],
      [5, 5, "unmeasured depth counted at half"],
    );
    assert.ok(
      liq?.reasons.includes("depth reliability not measured: at most adequate") ||
        liq?.label === "thin",
    );
  });
  void it("impact capacity uses Task 016's impact component: 5 contracts average 0.432, 1.2¢ over the 0.42 best", () => {
    const { liq } = run({ probability: signal(0.6, 0.66) });
    // 10 contracts average 0.441: 2.1¢ over the best, above the 2¢ limit; 9 average 0.44: exactly 2¢
    assert.deepEqual([liq?.capacity.impact, liq?.capacity.impactLimit], [9, 0.02]);
    assert.equal(run({ probability: signal(0.6, 0.66), costs: null }).liq?.capacity.impact, null);
  });
});

void describe("not tradeable: no EV and no capacity", () => {
  const book = (bids: [string, string][], asks: [string, string][]) => ({
    bids,
    asks,
    receivedAt: AS_OF - 30_000,
    venueTs: AS_OF - 31_000,
    stale: false,
    staleReasons: [] as string[],
  });
  const why = (b: ReturnType<typeof book>) => {
    const { r, liq } = run({ book: b });
    return [r.evaluable ? "evaluable" : r.reason, liq];
  };
  void it("one-sided, crossed, and below the minimum order", () => {
    assert.deepEqual(why(book([], [["0.42", "10"]])), ["not tradeable: one-sided book", null]);
    assert.deepEqual(why(book([["0.50", "10"]], [["0.42", "10"]])), [
      "not tradeable: crossed book",
      null,
    ]);
    assert.deepEqual(why(book([["0.40", "10"]], [["0.42", "3"]])), [
      "not tradeable: ask depth 3 below the minimum order of 5",
      null,
    ]);
  });
  void it("a stale book has no EV (Task 012's flag) and so no capacity", () => {
    const b = {
      ...book([["0.40", "10"]], [["0.42", "10"]]),
      stale: true,
      staleReasons: ["feed_not_confirmed"],
    };
    assert.deepEqual(why(b), ["stale order book: feed_not_confirmed", null]);
  });
});

void describe("this module never computes fees or impact itself", () => {
  void it("no liquidity source file walks a book or applies a fee: prices and costs come from Tasks 012, 014, 015 and 016", () => {
    const dir = new URL("./", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    assert.ok(files.length >= 8);
    for (const f of files) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "walkBook",
        "fillFee",
        "orderFee",
        "roundFee",
        "takerRate",
        "costs/fees.ts",
        "venue-data/executable.ts",
      ])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
    }
  });
});
