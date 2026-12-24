import { test } from "node:test";
import assert from "node:assert/strict";
import { fillFee } from "../costs/fees.ts";
import type { FeeParams } from "../costs/schedule.ts";
import { terms } from "../market-intel/fixtures-fake.ts";
import type { ContractTerms } from "../market-intel/terms.ts";
import type { RouteDecision, RouteRequest, RouterVenueInput } from "./router.ts";
import {
  account,
  ASKED,
  C,
  EQUIVALENT,
  feesWithRate,
  held,
  lv,
  routeNow as route,
  sportsFees,
  T0,
  USD,
} from "./test-kit.ts";
import type { Level } from "./types.ts";
import { fromMicro } from "./units.ts";

interface Q {
  asks?: Level[];
  bids?: Level[];
  cash?: bigint;
  position?: bigint;
  quotedAt?: number;
  expiresAt?: number;
  settlementMs?: number;
  fees?: FeeParams | null;
}
/** Each venue lists its own contract: sim-a the one asked for, the others equivalent ones. */
const termsAt = (venueId: string): ContractTerms =>
  venueId === "sim-a" ? ASKED : venueId === "sim-b" ? EQUIVALENT : terms("kalshi", venueId);
const vin = (venueId: string, q: Q = {}): RouterVenueInput => ({
  quote: {
    venueId,
    mode: "simulation",
    contractId: termsAt(venueId).spec.identity.contractId,
    bids: q.bids ?? lv([400_000, 500]),
    asks: q.asks ?? lv([420_000, 500]),
    quotedAt: q.quotedAt ?? T0 - 100,
    expiresAt: q.expiresAt ?? T0 + 5_000,
    feeParams: q.fees === undefined ? sportsFees() : q.fees,
    feeScheduleRef: "sports_fees_v3",
    settlementMs: q.settlementMs ?? 2_000,
  },
  terms: termsAt(venueId),
  freeCashMicro: q.cash ?? 10_000n * USD,
  freePositionContracts: q.position ?? 0n,
});
const req = (over: Partial<RouteRequest> = {}): RouteRequest => ({
  user: { id: "u1", eligible: true },
  venueAllowlist: ["sim-a", "sim-b"],
  contractId: C,
  asked: ASKED,
  exposure: account(),
  side: "buy",
  qty: 100n,
  limitPriceMicro: 500_000n,
  now: T0,
  venues: [vin("sim-a"), vin("sim-b")],
  maxQuoteAgeMs: 2_000,
  maxSlippageMicro: null,
  maxSettlementMs: null,
  allowPartial: false,
  minFillQty: 0n,
  minSplitBenefitMicro: 0n,
  ...over,
});
type Routed = Extract<RouteDecision, { kind: "route" }>;
const routed = (d: RouteDecision): Routed => {
  assert.equal(d.kind, "route", JSON.stringify(d.reasons));
  return d;
};
const codes = (d: RouteDecision): string[] => d.reasons.map((r) => r.code);
const noTrade = (d: RouteDecision): string => {
  assert.equal(d.kind, "no_trade");
  return d.code;
};

void test("eligibility is an input: unknown is refused, false is refused, only true routes", () => {
  assert.equal(noTrade(route(req({ user: { id: "u1" } }))), "eligibility_unknown");
  assert.equal(noTrade(route(req({ user: { id: "u1", eligible: null } }))), "eligibility_unknown");
  assert.equal(noTrade(route(req({ user: { id: "u1", eligible: false } }))), "user_not_eligible");
  assert.equal(route(req()).kind, "route");
});

void test("a venue off the allowlist is never used, however good its price", () => {
  const cheap = vin("sim-x", { asks: lv([100_000, 1_000]) });
  const d = routed(route(req({ venues: [vin("sim-a"), cheap] })));
  assert.deepEqual(
    d.legs.map((l) => l.venueId),
    ["sim-a"],
  );
  assert.ok(d.reasons.some((r) => r.venueId === "sim-x" && r.code === "not_on_allowlist"));
  assert.equal(noTrade(route(req({ venueAllowlist: [] }))), "no_usable_venue");
});

void test("an adapter that does not say simulation is refused even when allowlisted", () => {
  const live = vin("sim-b");
  const forged = { ...live, quote: { ...live.quote, mode: "live" } } as unknown as RouterVenueInput;
  const d = routed(route(req({ venues: [vin("sim-a"), forged] })));
  assert.ok(d.reasons.some((r) => r.venueId === "sim-b" && r.code === "not_simulation"));
  assert.deepEqual(
    d.legs.map((l) => l.venueId),
    ["sim-a"],
  );
});

void test("quote expiry and staleness: an expired, too-old or fee-less quote is refused", () => {
  const d = route(
    req({
      venueAllowlist: ["sim-a", "sim-b", "sim-c"],
      venues: [
        vin("sim-a", { expiresAt: T0 }),
        vin("sim-b", { quotedAt: T0 - 2_001 }),
        vin("sim-c", { fees: null }),
      ],
    }),
  );
  assert.equal(noTrade(d), "no_usable_venue");
  assert.deepEqual(
    d.reasons.filter((r) => r.stage === "quote").map((r) => [r.venueId, r.code]),
    [
      ["sim-a", "quote_expired"],
      ["sim-b", "quote_stale"],
      ["sim-c", "no_fee_rules"],
    ],
  );
});

void test("size-aware: the best venue for 10 contracts is not the best venue for 200", () => {
  const venues = [
    vin("sim-a", { asks: lv([420_000, 10], [480_000, 500]) }),
    vin("sim-b", { asks: lv([430_000, 500]) }),
  ];
  const small = routed(route(req({ qty: 10n, venues })));
  assert.deepEqual(
    small.legs.map((l) => [l.venueId, l.qty]),
    [["sim-a", 10n]],
  );
  // 200 contracts: one venue at a time, sim-b (86.00 + fees) beats sim-a (95.40 + fees);
  // taking sim-a's 10 at 0.42 first saves about 0.10, which a $1 required benefit does not justify.
  const large = routed(route(req({ qty: 200n, venues, minSplitBenefitMicro: USD })));
  assert.deepEqual(
    large.legs.map((l) => [l.venueId, l.qty]),
    [["sim-b", 200n]],
  );
  assert.ok(codes(large).includes("single_venue_preferred"));
  const split = routed(route(req({ qty: 200n, venues })));
  assert.deepEqual(
    split.legs.map((l) => [l.venueId, l.qty, l.limitPriceMicro]),
    [
      ["sim-a", 10n, 420_000n],
      ["sim-b", 190n, 430_000n],
    ],
  );
  assert.ok(codes(split).includes("split_is_cheaper"));
  assert.ok(split.expectedAllInMicro < large.expectedAllInMicro);
});

void test("fees decide between equal prices, and the fee is the costs module's, level by level", () => {
  const venues = [
    vin("sim-a", { asks: lv([420_000, 60], [440_000, 500]) }),
    vin("sim-b", { asks: lv([420_000, 60], [440_000, 500]), fees: feesWithRate(0.02) }),
  ];
  const d = routed(route(req({ venues, minSplitBenefitMicro: 1_000n * USD })));
  assert.deepEqual(
    d.legs.map((l) => l.venueId),
    ["sim-b"],
  );
  const p = feesWithRate(0.02);
  const fee =
    Math.round(fillFee(p, 60, fromMicro(420_000n), "taker") * 1e6) +
    Math.round(fillFee(p, 40, fromMicro(440_000n), "taker") * 1e6);
  assert.equal(d.expectedFeeMicro, BigInt(fee));
  assert.equal(d.expectedNotionalMicro, 60n * 420_000n + 40n * 440_000n);
  assert.equal(d.expectedAllInMicro, d.expectedNotionalMicro + d.expectedFeeMicro);
});

void test("price limit: no level beyond it is planned, each leg's limit is within it, and nothing inside it is a no-trade", () => {
  const venues = [vin("sim-a", { asks: lv([420_000, 30], [460_000, 500]) })];
  const d = routed(route(req({ venues, limitPriceMicro: 450_000n, allowPartial: true })));
  assert.equal(d.routedQty, 30n);
  assert.equal(d.unroutedQty, 70n);
  assert.ok(d.legs.every((l) => l.limitPriceMicro <= 450_000n));
  assert.ok(d.legs.every((l) => l.takes.every((t) => t.priceMicro <= 450_000n)));
  assert.equal(
    noTrade(route(req({ venues, limitPriceMicro: 410_000n }))),
    "no_liquidity_within_limits",
  );
});

void test("slippage bound: levels too far from the best price are left alone", () => {
  const venues = [vin("sim-a", { asks: lv([420_000, 30], [425_000, 30], [460_000, 500]) })];
  const d = routed(route(req({ venues, maxSlippageMicro: 10_000n, allowPartial: true })));
  assert.equal(d.routedQty, 60n);
  assert.equal(d.legs[0]?.limitPriceMicro, 425_000n);
});

void test("partial plans are explicit: refused unless allowed, bounded by a minimum, and the remainder is stated", () => {
  const venues = [vin("sim-a", { asks: lv([420_000, 30]) })];
  assert.equal(noTrade(route(req({ venues }))), "no_liquidity_within_limits");
  assert.equal(
    noTrade(route(req({ venues, allowPartial: true, minFillQty: 50n }))),
    "below_minimum_fill",
  );
  const d = routed(route(req({ venues, allowPartial: true, minFillQty: 30n })));
  assert.deepEqual([d.requestedQty, d.routedQty, d.unroutedQty], [100n, 30n, 70n]);
  assert.ok(codes(d).includes("partial_plan"));
});

void test("capital: a venue's free cash caps what is routed there, fee included; no capital anywhere is a no-trade", () => {
  // 42.00 buys 100 at 0.42 before fees; the fee (1.218) does not fit, so fewer are affordable.
  const poor = vin("sim-a", { cash: 42n * USD });
  const d = routed(route(req({ venues: [poor], allowPartial: true })));
  const leg = d.legs[0];
  assert.ok(leg);
  assert.equal(leg.qty, 97n);
  assert.ok(leg.expectedNotionalMicro + leg.expectedFeeMicro <= 42n * USD);
  assert.equal(noTrade(route(req({ venues: [poor] }))), "insufficient_capital");
  assert.equal(
    noTrade(route(req({ venues: [vin("sim-a", { cash: 0n })], allowPartial: true }))),
    "insufficient_capital",
  );
  const two = routed(route(req({ venues: [poor, vin("sim-b", { asks: lv([430_000, 500]) })] })));
  assert.deepEqual(
    two.legs.map((l) => [l.venueId, l.qty]),
    [
      ["sim-a", 97n],
      ["sim-b", 3n],
    ],
  );
});

void test("no atomicity: a two-venue plan says so and states the exposure if only one leg fills", () => {
  const venues = [
    vin("sim-a", { asks: lv([420_000, 60]) }),
    vin("sim-b", { asks: lv([430_000, 60]) }),
  ];
  const d = routed(route(req({ venues })));
  assert.equal(d.atomic, false);
  assert.equal(d.legs.length, 2);
  assert.ok(codes(d).includes("split_fills_more"));
  assert.ok(codes(d).includes("not_atomic"));
  const a = d.legs.at(0);
  const b = d.legs.at(1);
  assert.ok(a && b);
  assert.deepEqual([a.ifOnlyThisLegFills.filledQty, a.ifOnlyThisLegFills.unfilledQty], [60n, 40n]);
  assert.deepEqual([b.ifOnlyThisLegFills.filledQty, b.ifOnlyThisLegFills.unfilledQty], [40n, 60n]);
  assert.equal(a.ifOnlyThisLegFills.cashMicro, a.expectedNotionalMicro + a.expectedFeeMicro);
  assert.equal(a.ifOnlyThisLegFills.filledQty + b.ifOnlyThisLegFills.filledQty, d.routedQty);
});

void test("settlement: a venue slower than the bound is not used, and the faster venue wins a tie", () => {
  const venues = [vin("sim-a", { settlementMs: 60_000 }), vin("sim-b", { settlementMs: 1_000 })];
  const tie = routed(route(req({ venues })));
  assert.deepEqual(
    tie.legs.map((l) => l.venueId),
    ["sim-b"],
  );
  const d = route(req({ venues: [venues[0] ?? vin("sim-a")], maxSettlementMs: 30_000 }));
  assert.equal(noTrade(d), "no_usable_venue");
  assert.ok(codes(d).includes("settlement_too_slow"));
});

void test("a sell walks the bids, needs the position, and nets fees out of proceeds", () => {
  const venues = [
    vin("sim-a", { bids: lv([400_000, 50], [380_000, 500]), position: 80n }),
    vin("sim-b", { bids: lv([395_000, 500]), position: 0n }),
  ];
  const d = routed(
    route(
      req({
        side: "sell",
        qty: 80n,
        limitPriceMicro: 370_000n,
        venues,
        allowPartial: true,
        exposure: account(1_000_000, [held({ contracts: 80 })]),
      }),
    ),
  );
  assert.deepEqual(
    d.legs.map((l) => [l.venueId, l.qty, l.limitPriceMicro]),
    [["sim-a", 80n, 380_000n]],
  );
  assert.equal(d.expectedAllInMicro, d.expectedNotionalMicro - d.expectedFeeMicro);
  assert.ok(d.legs.every((l) => l.takes.every((t) => t.priceMicro >= 370_000n)));
});

void test("invalid requests are a no-trade, not an exception", () => {
  assert.equal(noTrade(route(req({ qty: 0n }))), "invalid_request");
  assert.equal(noTrade(route(req({ limitPriceMicro: 1_000_000n }))), "invalid_request");
});

void test("reproducible and explainable: the same inputs give the identical decision, in any venue order, with a reason trail", () => {
  const venues = [
    vin("sim-a", { asks: lv([420_000, 10], [480_000, 500]) }),
    vin("sim-b", { asks: lv([430_000, 500]) }),
    vin("sim-x"),
  ];
  const a = route(req({ qty: 200n, venues }));
  const b = route(req({ qty: 200n, venues }));
  assert.deepEqual(a, b);
  const shuffled = route(req({ qty: 200n, venues: [...venues].reverse() }));
  assert.deepEqual({ ...shuffled, inputDigest: a.inputDigest }, a);
  assert.match(a.inputDigest, /^[0-9a-f]{16}$/);
  assert.notEqual(route(req({ qty: 201n, venues })).inputDigest, a.inputDigest);
  const stages = new Set(a.reasons.map((r) => r.stage));
  for (const s of ["eligibility", "request", "venue", "levels", "compare", "decision"])
    assert.ok(stages.has(s as "venue"), s);
  assert.ok(a.reasons.every((r) => r.detail.length > 0));
});
