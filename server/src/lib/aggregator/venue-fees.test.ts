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
    assert.equal(r.summary.ratesConfirmed, true);
    assert.doesNotMatch(r.summary.rule, /Not confirmed/);
  });

  void it("Kalshi: 7% taker, rounded up to the cent, with its sources", () => {
    const r = rule("kalshi");
    assert.equal(r.params.takerRate, 0.07);
    assert.equal(r.params.rounding, "up");
    assert.match(
      r.summary.rule,
      /contracts × 7% × price × \(1 − price\), rounded up to the next cent/,
    );
    assert.match(r.summary.rule, /at 1\.75%/);
    assert.ok(r.summary.sources.includes("https://kalshi.com/fee-schedule"));
    assert.ok(r.summary.sources.includes("https://kalshi.com/docs/kalshi-fee-schedule.pdf"));
    assert.equal(r.summary.caveat, null);
  });

  void it("Kalshi's rates were read first-hand on 2026-12-07, so the rule states them plainly", () => {
    const r = rule("kalshi");
    assert.equal(r.summary.ratesConfirmed, true);
    assert.match(r.summary.rule, /^Taker fee = contracts × 7%/);
    assert.doesNotMatch(r.summary.rule, /Not confirmed/);
    assert.equal(r.summary.rateSource, "https://kalshi.com/fee-schedule");
  });

  void it("the review status is the data file's own: a reviewed version states its rates plainly", () => {
    const stored = venueFeeRule("kalshi", NOW);
    assert.equal(stored.available, true);
    const reviewed = venueFeeRule("kalshi", NOW, [
      {
        version: 9,
        validFrom: 0,
        retrievedAt: 0,
        summary: "",
        sources: [],
        feeTypes: { quadratic_with_maker_fees: stored.params },
        other: [],
        assumptions: [],
        review: "reviewed",
      },
    ]);
    assert.equal(reviewed.available && reviewed.summary.ratesConfirmed, true);
    assert.match(reviewed.available ? reviewed.summary.rule : "", /^Taker fee = contracts × 7%/);
    const detected = venueFeeRule("polymarket", NOW, [
      {
        version: 3,
        validFrom: 0,
        retrievedAt: 0,
        summary: "",
        sources: [],
        feeTypes: { sports_fees_v3: rule("polymarket").params },
        other: [],
        assumptions: [],
        review: "detected",
      },
    ]);
    assert.equal(detected.available && detected.summary.ratesConfirmed, false);
    assert.match(detected.available ? detected.summary.rule : "", /has not been reviewed/);
    const unverified = venueFeeRule("kalshi", NOW, [
      {
        version: 1,
        validFrom: 0,
        retrievedAt: 0,
        summary: "",
        sources: [],
        feeTypes: { quadratic_with_maker_fees: stored.params },
        other: [],
        assumptions: [],
        review: "unverified",
      },
    ]);
    assert.equal(unverified.available && unverified.summary.ratesConfirmed, false);
    assert.match(
      unverified.available ? unverified.summary.rule : "",
      /^Not confirmed \(the rates were not read first-hand from Kalshi's fee schedule\)\. As recorded: Taker fee/,
    );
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
      priceBps: 7200,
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

  void it("an odd stake is counted in whole numbers: $7 at 7¢ is 100 contracts, not 99", () => {
    assert.equal(Math.floor(7 / 0.07), 99, "the float division this replaces");
    const c = orderBookStakeCost({
      venue: "kalshi",
      stakeUsd: 7,
      priceBps: 700,
      priceBasis: "ask",
      params: rule("kalshi").params,
    });
    assert.equal(c.available, true);
    assert.equal(c.contracts, 100);
    assert.equal(c.notionalUsd, 7);
    assert.equal(c.feeUsd, 0.46, "0.07 × 100 × 0.07 × 0.93 = 0.4557 → 0.46");
    assert.equal(c.totalUsd, 7.46);
    // The fee is on top, so this total is over the stake, and the note says so.
    assert.match(c.note, /fee is charged on top, so the total is \$0\.46 over the \$7 stake/);
    // Other divisions that floats get wrong.
    for (const [stakeUsd, priceBps, contracts] of [
      [3, 300, 100],
      [9, 900, 100],
      [58, 2900, 200],
      [100, 2900, 344],
    ] as const) {
      const x = orderBookStakeCost({
        venue: "kalshi",
        stakeUsd,
        priceBps,
        priceBasis: "ask",
        params: rule("kalshi").params,
      });
      assert.equal(
        x.available && x.contracts,
        contracts,
        `${String(stakeUsd)} at ${String(priceBps)}`,
      );
    }
  });

  void it("the note is true whichever side of the stake the total lands", () => {
    const base = {
      venue: "kalshi" as const,
      priceBasis: "ask" as const,
      params: rule("kalshi").params,
    };
    // 10 contracts at 99¢ = $9.90, fee 1¢: under the stake.
    const under = orderBookStakeCost({ ...base, stakeUsd: 10, priceBps: 9900 });
    assert.equal(under.available && under.totalUsd, 9.91);
    assert.match(
      under.available ? under.note : "",
      /Whole contracts only.*\$0\.09 under the \$10 stake/,
    );
    // 138 contracts at 72¢ = $99.36, fee $1.95: over it.
    const over = orderBookStakeCost({ ...base, stakeUsd: 100, priceBps: 7200 });
    assert.match(over.available ? over.note : "", /\$1\.31 over the \$100 stake/);
    const poly = orderBookStakeCost({
      venue: "polymarket",
      stakeUsd: 100,
      priceBps: 5000,
      priceBasis: "ask",
      params: rule("polymarket").params,
    });
    assert.match(poly.available ? poly.note : "", /^The stake sets.*\$2\.50 over the \$100 stake/);
    const mantua = mantuaStakeCost(100, {
      amountOutRaw: "160000000",
      feeUsdcRaw: "150000",
      ratePips: 4000,
    });
    assert.match(
      mantua.available ? mantua.note : "",
      /comes out of the stake, so the total is the stake/,
    );
  });

  void it("Polymarket sells fractions and adds the fee on top", () => {
    const c = orderBookStakeCost({
      venue: "polymarket",
      stakeUsd: 100,
      priceBps: 5000,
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
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 100, priceBps: null }).available, false);
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 100, priceBps: 10_000 }).available, false);
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 1, priceBps: 9000 }).available, true);
    assert.equal(orderBookStakeCost({ ...base, stakeUsd: 0.5, priceBps: 9000 }).available, false);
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
