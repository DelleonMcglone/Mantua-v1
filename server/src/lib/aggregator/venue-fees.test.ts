import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mantuaStakeCost,
  orderBookStakeCost,
  takerFeeUsd,
  venueFeeRule,
  MANTUA_FEE_SUMMARY,
} from "./venue-fees.ts";

const NOW = Date.parse("2026-12-07T18:00:00Z");

function rule(venue: "polymarket" | "kalshi") {
  const r = venueFeeRule(venue, NOW);
  assert.equal(r.available, true);
  return r;
}

void describe("venue fee rules come from the stored schedules", () => {
  void it("Polymarket: the sports taker rate of the version in force, makers free", () => {
    const r = rule("polymarket");
    assert.equal(r.params.takerRate, 0.05);
    assert.equal(r.version, 2);
    assert.match(r.summary.rule, /contracts × 5% × price × \(1 − price\)/);
    assert.match(r.summary.rule, /maker\) orders pay nothing/);
    assert.ok(r.summary.sources.includes("https://docs.polymarket.com/trading/fees"));
    assert.equal(r.summary.caveat, null);
  });

  void it("Kalshi: 7% taker, rounded up to the cent, with its sources and its caveat", () => {
    const r = rule("kalshi");
    assert.equal(r.params.takerRate, 0.07);
    assert.equal(r.params.rounding, "up");
    assert.match(
      r.summary.rule,
      /contracts × 7% × price × \(1 − price\), rounded up to the next cent/,
    );
    assert.match(r.summary.rule, /at 1\.75%/);
    assert.ok(r.summary.sources.includes("https://kalshi.com/docs/kalshi-fee-schedule.pdf"));
    assert.match(r.summary.caveat ?? "", /partial/);
  });

  void it("before a schedule's first version there is no rule, not a guess", () => {
    const r = venueFeeRule("kalshi", Date.parse("2025-06-01T00:00:00Z"));
    assert.equal(r.available, false);
  });
});

void describe("taker fee", () => {
  void it("Polymarket's documented examples: 100 shares cost $1.25 at 0.50 and $0.45 at 0.10", () => {
    const p = rule("polymarket").params;
    assert.equal(takerFeeUsd(p, 100, 0.5), 1.25);
    assert.equal(takerFeeUsd(p, 100, 0.1), 0.45);
  });

  void it("Kalshi: 100 contracts at 0.50 cost $1.75; a part cent rounds up", () => {
    const p = rule("kalshi").params;
    assert.equal(takerFeeUsd(p, 100, 0.5), 1.75, "a whole cent is not lifted by float noise");
    assert.equal(takerFeeUsd(p, 7, 0.5), 0.13, "0.1225 rounds up");
    assert.equal(takerFeeUsd(p, 1, 0.99), 0.01, "0.000693 still costs a cent");
  });

  void it("no contracts or a price at the bounds is no fee", () => {
    const p = rule("kalshi").params;
    assert.equal(takerFeeUsd(p, 0, 0.5), 0);
    assert.equal(takerFeeUsd(p, 10, 1), 0);
  });
});

void describe("cost of a stake", () => {
  void it("Kalshi sells whole contracts and adds the fee on top", () => {
    const c = orderBookStakeCost({
      venue: "kalshi",
      stakeUsd: 100,
      price: 0.72,
      priceBasis: "ask",
      params: rule("kalshi").params,
    });
    assert.equal(c.available, true);
    assert.equal(c.contracts, 138);
    assert.equal(c.notionalUsd, 99.36);
    assert.equal(c.feeUsd, 1.95, "0.07 × 138 × 0.72 × 0.28 = 1.9475 → 1.95");
    assert.equal(c.totalUsd, 101.31);
    assert.equal(c.effectivePrice, 0.7341);
  });

  void it("Polymarket sells fractions and adds the fee on top", () => {
    const c = orderBookStakeCost({
      venue: "polymarket",
      stakeUsd: 100,
      price: 0.5,
      priceBasis: "ask",
      params: rule("polymarket").params,
    });
    assert.equal(c.available, true);
    assert.equal(c.contracts, 200);
    assert.equal(c.feeUsd, 2.5);
    assert.equal(c.totalUsd, 102.5);
    assert.equal(c.effectivePrice, 0.5125);
  });

  void it("no price, or a stake under one contract, is unavailable", () => {
    const params = rule("kalshi").params;
    const base = { venue: "kalshi" as const, priceBasis: "ask" as const, params };
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 100, price: null }).available, false);
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 100, price: 1 }).available, false);
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 1, price: 0.9 }).available, true);
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 0.5, price: 0.9 }).available, false);
  });

  void it("Mantua: the pool's quote, fee inside the stake", () => {
    const c = mantuaStakeCost(100, {
      amountOutRaw: "160000000",
      feeUsdcRaw: "150000",
      ratePips: 4000,
    });
    assert.equal(c.available, true);
    assert.equal(c.contracts, 160);
    assert.equal(c.feeUsd, 0.15);
    assert.equal(c.totalUsd, 100);
    assert.equal(c.effectivePrice, 0.625);
    assert.match(c.note, /rate 0\.4% now/);
    assert.match(MANTUA_FEE_SUMMARY.rule, /between 0\.1% and 0\.7%/);
  });

  void it("Mantua: an empty quote is unavailable", () => {
    assert.equal(
      mantuaStakeCost(100, { amountOutRaw: "0", feeUsdcRaw: "0", ratePips: 1000 }).available,
      false,
    );
  });
});
