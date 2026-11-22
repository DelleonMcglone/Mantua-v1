import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { costModel } from "../costs/model.ts";
import { fileVersions } from "../costs/schedule.ts";
import { evaluate } from "./evaluate.ts";
import { AS_OF, inputs, samplesBetween } from "./evaluate-fake.ts";

const costs = costModel(fileVersions);
const risk = { sd: 0.01, pairs: 100, mean: 0.002 };
const priceRisk = { tight: risk, medium: risk, wide: risk };
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
const run = (over: Parameters<typeof inputs>[0] = {}) => {
  const r = evaluate(inputs({ size: 10, costs, priceRisk, ...over }));
  if (!r.evaluable || !r.costs || !r.netEv) throw new Error(r.evaluable ? "no costs" : r.reason);
  return { ...r, costs: r.costs, netEv: r.netEv };
};

void describe("net EV (Task 016): no double counting, hand-computed", () => {
  void it("buy 10 (3 @ 0.42 + 7 @ 0.45): net EV = payout − (average fill + fees + delay + other) per contract", () => {
    const r = run();
    // fees 0.12317, delay 10 × 0.002 = 0.02, other 0 → 0.14317 for 10 contracts → 0.01432 each
    const per = (name: string) =>
      r.costs.components.find((c) => c.name === name)?.perContract ?? NaN;
    assert.deepEqual(
      [r.price.averagePrice, per("fees"), per("delay"), per("other")],
      [0.441, 0.01232, 0.002, 0],
    );
    assert.equal(r.netEv.perContract, r4(r.payout.probability - (0.441 + 0.01432)));
    assert.equal(r.netEv.total, r4(r.netEv.perContract * 10));
  });
  void it("spread and impact are shown but never subtracted again: gross EV − net EV = fees + delay + other only", () => {
    const r = run();
    assert.equal(r4(r.ev.perContract - r.netEv.perContract), r4(r.costs.subtractPerContract));
    const inPrice = r.costs.components
      .filter((c) => c.inFillPrice)
      .reduce((a, c) => a + c.perContract, 0);
    assert.equal(r4(inPrice), r4(r.price.averagePrice - (r.costs.mid ?? NaN)));
    assert.ok(inPrice > 0);
  });
  void it("the output says what is included and is labelled after costs", () => {
    const r = run();
    assert.equal(r.netEv.basis, "after fees and execution costs");
    assert.deepEqual(r.includes.slice(2), [
      "spread (inside the fill price)",
      "impact (inside the fill price)",
      "fees",
      "delay",
      "other",
    ]);
    assert.deepEqual(r.excludes, [
      "per-account costs (deposit, withdrawal, conversion): shown, not allocated to trades",
    ]);
    assert.deepEqual([r.costs.model, r.costs.schedule.version], ["costs-016/1", 2]);
  });
  void it("the net interval is the gross interval shifted by the fixed costs (same draws)", () => {
    const r = run();
    assert.ok(
      Math.abs(r.ev.interval.low - r.netEv.interval.low - r.costs.subtractPerContract) < 0.0002,
    );
    assert.ok(
      Math.abs(r.ev.interval.high - r.netEv.interval.high - r.costs.subtractPerContract) < 0.0002,
    );
  });
  void it("labels apply to net EV: an edge that clears the price but not the costs is not positive", () => {
    const signal = (lo: number, hi: number) => ({
      source: "signal" as const,
      signal: "s",
      version: "1",
      pHome: (lo + hi) / 2,
      samples: samplesBetween(lo, hi),
      evidence: true,
      asOf: AS_OF - 1,
    });
    const thin = { probability: signal(0.447, 0.453), priceRisk: null };
    const gross = evaluate(inputs({ size: 10, ...thin }));
    const net = evaluate(inputs({ size: 10, costs, ...thin }));
    assert.deepEqual([gross.label, net.label], ["positive", "negative"]);
    assert.equal(
      evaluate(inputs({ size: 10, costs, probability: signal(0.6, 0.66), priceRisk: null })).label,
      "positive",
    );
  });
  void it("the hurdle note: the edge over the mid needed at this size, beside the estimate", () => {
    const r = run();
    // (0.441 − 0.41) + 0.01432 = 0.04532 → 4.5 points
    assert.equal(r.netEv.hurdle.neededEdge, 0.0453);
    assert.match(
      r.netEv.hurdle.note,
      /^This contract needs a 4\.5-point edge over the mid at 10 contracts; the estimate is /,
    );
  });
  void it("before any recorded fee schedule, an EV with costs is not evaluable (no look-ahead)", () => {
    const r = evaluate(inputs({ size: 10, costs, asOf: Date.parse("2026-05-01T00:00:00Z") }));
    assert.equal(
      r.evaluable ? null : r.reason.startsWith("costs: no fee schedule") || r.reason,
      true,
    );
  });
});
