import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeBook } from "../venue-data/book.ts";
import { estimateCosts } from "./estimate.ts";
import { BOOK, input } from "./estimate-fake.ts";
import { fileVersions } from "./schedule.ts";
import type { CostInput, Costs } from "./types.ts";

const ok = (over: Partial<CostInput> = {}): Costs => {
  const c = estimateCosts(input(over));
  if (!c.available) throw new Error(c.reason);
  return c;
};
const usd = (c: Costs, name: string) => c.components.find((x) => x.name === name)?.usd;

void describe("estimateCosts (Task 016; hand-computed on a three-level book)", () => {
  void it("buy 10: 3 @ 0.42 + 7 @ 0.45, mid 0.41 — each component", () => {
    const c = ok();
    assert.deepEqual(
      [
        c.averagePrice,
        c.mid,
        usd(c, "spread"),
        usd(c, "impact"),
        usd(c, "fees"),
        usd(c, "delay"),
        usd(c, "other"),
      ],
      [0.441, 0.41, 0.1, 0.21, 0.12317, 0.02, 0],
    );
    assert.deepEqual(
      [c.totalUsd, c.subtractUsd, c.subtractPerContract],
      [0.45317, 0.14317, 0.01432],
    );
    assert.deepEqual(c.components.find((x) => x.name === "delay")?.rangeUsd, [-0.10816, 0.14816]);
  });
  void it("the decomposition: spread + impact = (average fill − mid) × contracts, and only the rest is subtracted", () => {
    const c = ok();
    assert.equal(
      (usd(c, "spread") ?? 0) + (usd(c, "impact") ?? 0),
      Math.round((c.averagePrice - (c.mid ?? 0)) * c.filledContracts * 1e5) / 1e5,
    );
    assert.deepEqual(
      c.components.filter((x) => !x.inFillPrice).map((x) => x.name),
      ["fees", "delay", "other"],
    );
    assert.equal(
      c.subtractUsd,
      Math.round(((usd(c, "fees") ?? 0) + (usd(c, "delay") ?? 0) + (usd(c, "other") ?? 0)) * 1e5) /
        1e5,
    );
  });
  void it("an order too large for the book: costs on what fills, and the unfilled size", () => {
    const c = ok({ size: 25 });
    assert.deepEqual([c.filledContracts, c.unfilledContracts, usd(c, "fees")], [10, 15, 0.12317]);
  });
  void it("no measured price history: delay is zero and listed as excluded; a favourable drift is not credited", () => {
    const none = ok({ priceRisk: null });
    assert.equal(usd(none, "delay"), 0);
    assert.ok(none.excludes.includes("delay cost (not measured)"));
    assert.equal(
      usd(ok({ priceRisk: { sd: 0.01, pairs: 100, mean: -0.004, bucket: "tight" } }), "delay"),
      0,
    );
  });
  void it("per-account costs are listed apart and never added to the total", () => {
    const c = ok();
    assert.ok(c.perAccount.some((p) => p.name === "deposit and withdrawal" && p.usd === null));
    assert.equal(c.totalUsd, 0.45317);
  });
  void it("the schedule version and its sources travel with the estimate", () => {
    const c = ok();
    assert.deepEqual(
      [c.schedule.version, c.schedule.feeType, c.schedule.review],
      [2, "sports_fees_v3", "reviewed"],
    );
    assert.ok(c.sources.includes("https://docs.polymarket.com/trading/fees"));
  });
  void it("fees of the time: as_of in October 2026 uses version 1; before any recorded version, no costs", () => {
    assert.equal(ok({ asOf: Date.parse("2026-10-01T00:00:00Z") }).schedule.version, 1);
    assert.deepEqual(estimateCosts(input({ asOf: Date.parse("2026-05-01T00:00:00Z") })), {
      available: false,
      reason: "no fee schedule in force at as_of",
    });
  });
  void it("a one-sided or empty book", () => {
    const noBids = ok({ book: makeBook([], BOOK.asks) });
    assert.deepEqual([noBids.mid, usd(noBids, "spread")], [null, 0]);
    assert.deepEqual(estimateCosts(input({ book: makeBook(BOOK.bids, []) })), {
      available: false,
      reason: "nothing to buy at as_of",
    });
  });
});

void describe("maker and exit paths", () => {
  void it("a resting bid at 0.40 pays no fee; not filled costs (0.42 − 0.40) + taker fee per contract, weighted", () => {
    const c = ok({ orderType: "maker", makerFill: { probability: 0.3, pairs: 80 } });
    assert.deepEqual(
      [c.averagePrice, usd(c, "fees"), usd(c, "impact"), usd(c, "spread")],
      [0.4, 0, 0, -0.1],
    );
    assert.deepEqual(
      [c.maker?.costIfNotFilledPerContract, c.maker?.expectedNotFilledCostPerContract],
      [0.03218, 0.02253],
    );
    assert.match(c.maker?.note ?? "", /^Approximate/);
    assert.equal(ok({ orderType: "maker" }).maker?.fillProbability, null);
  });
  void it("closing before settlement: the sale's spread, impact and fee on the book at as_of, not subtracted", () => {
    const c = ok({ path: "close_before_settlement" });
    assert.deepEqual(
      c.exit?.components.map((x) => [x.name, x.usd]),
      [
        ["spread", 0.05],
        ["impact", 0],
        ["fees", 0.06],
      ],
    );
    assert.equal(c.subtractUsd, 0.14317);
    assert.equal(ok().exit, null);
  });
  void it("a schedule that rounds up (Kalshi's) gives no estimate instead of a rounded-to-nearest fee", () => {
    const r = estimateCosts(
      input({
        venue: "kalshi",
        versions: fileVersions("kalshi"),
        feeType: "quadratic_with_maker_fees",
        asOf: Date.parse("2026-12-08T00:00:00Z"),
      }),
    );
    assert.equal(r.available, false);
    assert.match(r.reason, /rounds fees "up"/);
  });
  void it("a fee number or a price movement that is not a number gives no estimate", () => {
    const [v] = fileVersions("polymarket");
    assert.ok(v);
    const p = v.feeTypes["sports_fees_v3"];
    assert.ok(p);
    for (const takerRate of [Number.NaN, Number.POSITIVE_INFINITY, -0.05, "0.05", undefined]) {
      const bad = { ...v, feeTypes: { sports_fees_v3: { ...p, takerRate: takerRate as number } } };
      const r = estimateCosts(input({ versions: [bad] }));
      assert.equal(r.available, false, String(takerRate));
      assert.match(r.reason, /takerRate/);
    }
    for (const over of [
      { mean: Number.NaN },
      { sd: Number.POSITIVE_INFINITY },
      { pairs: Number.NaN },
    ])
      assert.equal(
        estimateCosts(
          input({ priceRisk: { sd: 0.01, pairs: 100, mean: 0.002, bucket: "medium", ...over } }),
        ).available,
        false,
      );
  });
});
