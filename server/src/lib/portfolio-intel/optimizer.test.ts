import { test } from "node:test";
import assert from "node:assert/strict";
import { committedContext } from "./context.ts";
import {
  APPROVED,
  AS_OF,
  calm,
  CAPITAL,
  DAY,
  EVENTS,
  KICKOFF,
  POLICY_LIMITS,
  SIGNAL,
  candidate,
  costsAt,
  edge,
  event,
  input,
  pos,
  settingsFor,
} from "./intel-fake.ts";
import { NO_SIGNAL_REASON, allocateInjected, approvalOf } from "./optimizer-internal.ts";

const WHEN = { asOf: AS_OF, kickoffMs: KICKOFF };

void test("with no approved signal the allocation is zero and says why", () => {
  const a = allocateInjected(
    input({
      candidates: [
        candidate({ expectedReturn: null }),
        candidate({ eventId: "b1", expectedReturn: null }),
      ],
    }),
  );
  assert.equal(a.status, "no_action");
  assert.deepEqual(a.reasons, [NO_SIGNAL_REASON]);
  assert.deepEqual(a.allocations, []);
  assert.equal(a.totals.stakeUsd, 0);
  assert.deepEqual(a.totals.expectedNetUsd, { central: 0, conservative: 0 });
  assert.ok(a.leftOut.every((x) => x.reason === NO_SIGNAL_REASON));
  assert.deepEqual(a.comparison.proposed, a.comparison.noAction);
});

void test("a claimed signal counts only when the eligibility list approves that signal and version", () => {
  const ok = approvalOf(candidate(), APPROVED, WHEN);
  assert.deepEqual(ok, { approved: true, identity: "synthetic-model@v1" });
  const cases = [
    { ...edge(0.7), version: "v2" },
    { ...edge(0.7), signal: "another-model" },
    { ...edge(0.7), segment: "playoffs" },
  ];
  for (const expectedReturn of cases) {
    const a = allocateInjected(
      input({
        candidates: [candidate({ expectedReturn })],
        eligibility: [{ ...SIGNAL, decision: "early", status: "approved", segments: ["regular"] }],
      }),
    );
    assert.equal(a.status, "no_action");
    assert.equal(a.totals.stakeUsd, 0);
  }
  // not approved, interim, an empty list, and the baseline itself
  for (const eligibility of [
    [{ ...APPROVED[0], status: "not approved" }],
    [{ ...APPROVED[0], status: "interim" }],
    [],
    [{ ...APPROVED[0], signal: "market consensus" }],
  ]) {
    const expectedReturn = { ...edge(0.7), signal: eligibility[0]?.signal ?? SIGNAL.signal };
    const a = allocateInjected(input({ candidates: [candidate({ expectedReturn })], eligibility }));
    assert.equal(a.status, "no_action");
    assert.match(a.leftOut[0].reason, /no approved signal \(D-163\)/);
  }
  // probabilities that are not usable are refused, not repaired
  const bad = approvalOf(candidate({ expectedReturn: { ...edge(0.7), p25: 0.8 } }), APPROVED, WHEN);
  assert.equal(bad.approved, false);
});

void test("under the committed policy, settings and eligibility list, a made-up signal gets nothing", () => {
  const ctx = committedContext(AS_OF, calm());
  assert.equal(ctx.limits.policyVersion, POLICY_LIMITS.policyVersion);
  const a = allocateInjected(input({ ...ctx }));
  assert.equal(a.status, "no_action");
  assert.equal(a.totals.stakeUsd, 0);
  assert.match(a.leftOut[0].reason, /synthetic-model@v1 is not approved on the eligibility list/);
});

void test("an approved return is sized within every limit, with the binding one named", () => {
  const a = allocateInjected(input());
  assert.equal(a.status, "allocated");
  assert.equal(a.policyVersion, POLICY_LIMITS.policyVersion);
  const [line] = a.allocations;
  // the per-position limit of the policy binds: 2% of 10,000
  assert.equal(line.bindingConstraint, "maximum per position (g1:home:yes:polymarket)");
  assert.ok(line.stakeUsd <= POLICY_LIMITS.maxPctPerPosition * CAPITAL);
  assert.ok(line.stakeUsd > POLICY_LIMITS.maxPctPerPosition * CAPITAL - 1);
  assert.equal(line.approvedSignal, "synthetic-model@v1");
  assert.ok(a.limits.length > 0 && a.limits.every((l) => l.ok));
  assert.deepEqual(a.bindingConstraints, [
    { constraint: line.bindingConstraint, candidates: [line.candidateId] },
  ]);
  // price and fees are the costs module's
  const k = costsAt(0.6)(line.contracts);
  assert.ok(k.available);
  assert.equal(line.feesUsd, Math.round(k.subtractUsd * 100) / 100);
  assert.equal(
    line.pricePerContract,
    Math.round((k.averagePrice + k.subtractPerContract) * 1e4) / 1e4,
  );
  assert.equal(a.totals.longestLockupDays, 2);
  assert.equal(a.totals.capitalDaysLocked, Math.round(line.stakeUsd * 2 * 100) / 100);
  // against the baseline: no action is the current portfolio, here empty
  assert.deepEqual(a.comparison.noAction, a.comparison.current);
  assert.equal(a.comparison.current.costUsd, 0);
  assert.equal(a.comparison.proposed.worstCaseUsd, -line.stakeUsd);
  // at market probabilities the change is expected to lose its costs
  assert.ok((a.comparison.proposed.expectedPnlAtMarketUsd ?? 0) < 0);
});

void test("the same game on another venue uses the same per-game room", () => {
  const held = pos({ eventId: "g1", outcome: "home", venue: "kalshi", costUsd: 250 });
  const a = allocateInjected(input({ existing: [held] }));
  const [line] = a.allocations;
  assert.equal(line.bindingConstraint, "maximum per game (g1)");
  assert.ok(line.stakeUsd <= 50 && line.stakeUsd > 49);
  // with the game's room already used, nothing is added
  const full = allocateInjected(input({ existing: [{ ...held, costUsd: 300 }] }));
  assert.equal(full.status, "no_action");
  assert.match(full.leftOut[0].reason, /its smallest size does not pass: maximum per game \(g1\)/);
});

void test("one exposure per event: the better venue is used, and an offsetting candidate is left out", () => {
  const a = allocateInjected(
    input({
      candidates: [
        candidate({ venue: "kalshi", costs: costsAt(0.62) }),
        candidate({ venue: "polymarket", costs: costsAt(0.6) }),
        candidate({ outcome: "away", costs: costsAt(0.4), expectedReturn: edge(0.5) }),
      ],
    }),
  );
  assert.equal(a.allocations.length, 1);
  const why = Object.fromEntries(a.leftOut.map((x) => [x.candidateId, x.reason]));
  // the away side ranks best, so it is kept and both home candidates give way
  assert.equal(a.allocations[0].candidateId, "g1-away-polymarket");
  assert.match(why["g1-home-polymarket"], /same event as g1-away-polymarket/);
  assert.match(why["g1-home-kalshi"], /same event/);
  const held = allocateInjected(
    input({
      existing: [pos({ eventId: "m1", outcome: "home", costUsd: 45 })],
      candidates: [
        candidate({
          eventId: "m1",
          outcome: "draw",
          costs: costsAt(0.27),
          expectedReturn: edge(0.35),
        }),
      ],
    }),
  );
  assert.equal(held.status, "no_action");
  assert.match(held.leftOut[0].reason, /would offset the position already held on home/);
});

void test("insufficient inputs leave a candidate out, each with its reason", () => {
  const events = [...EVENTS, event("u1", "epl", null)];
  const a = allocateInjected(
    input({
      events,
      maxLockupDays: 7,
      candidates: [
        candidate({ id: "unpriced", eventId: "u1" }),
        candidate({ id: "unknown-event", eventId: "zz" }),
        candidate({ id: "thin", eventId: "g2", liquidityLabel: "thin" }),
        candidate({ id: "dead", eventId: "g2", liquidityLabel: "not tradeable" }),
        candidate({ id: "no-fees", eventId: "b1", costs: costsAt(0.55, 20_000, "missing") }),
        candidate({ id: "no-depth", eventId: "b1", costs: costsAt(0.55, 4) }),
        candidate({ id: "long", eventId: "h1", settlesAt: AS_OF + 30 * DAY }),
        candidate({ id: "undated", eventId: "h1", settlesAt: null }),
        candidate({ id: "costly", eventId: "m1", costs: costsAt(0.7), expectedReturn: edge(0.72) }),
      ],
    }),
  );
  assert.equal(a.status, "no_action");
  assert.equal(a.totals.stakeUsd, 0);
  const why = Object.fromEntries(a.leftOut.map((x) => [x.candidateId, x.reason]));
  assert.match(why["unpriced"], /cannot be simulated \(no outcome probabilities\)/);
  assert.match(why["unknown-event"], /the event is not in the event list/);
  assert.equal(why["thin"], "liquidity is thin");
  assert.equal(why["dead"], "liquidity is not tradeable");
  assert.equal(why["no-fees"], "the costs module cannot price its smallest size");
  assert.equal(why["no-depth"], "the costs module cannot price its smallest size");
  assert.match(why["long"], /locked for more than 7 days/);
  assert.match(why["undated"], /settlement time is not known/);
  // central 0.72 against an ask of 0.70 looks like an edge; after fees, at the 25th percentile, it is not
  assert.match(why["costly"], /conservative net expected value after costs/);
  assert.equal(Object.keys(why).length, 9);
});

void test("shared limits are used in rank order: day room, capital and the Kelly budget", () => {
  const four = ["g1", "g2", "b1", "h1"].map((eventId, k) =>
    candidate({ eventId, costs: costsAt(0.6), expectedReturn: edge(0.7 + k * 0.01) }),
  );
  // 180 of the day's 1,000 is left: the best-ranked candidate takes it, and the others get nothing
  const opened = pos({ eventId: "m1", outcome: "draw", costUsd: 820, openedAt: AS_OF - 3_600_000 });
  const a = allocateInjected(input({ candidates: four, existing: [opened] }));
  assert.deepEqual(
    a.allocations.map((x) => x.candidateId),
    ["h1-home-polymarket"],
  );
  assert.equal(a.allocations[0].bindingConstraint, "maximum per day (opened today)");
  assert.ok(a.totals.stakeUsd <= 180);
  assert.ok(a.limits.every((l) => l.ok));
  const short = allocateInjected(input({ candidates: four, availableUsd: 250 }));
  assert.ok(short.totals.stakeUsd <= 250);
  assert.ok(
    short.allocations.some((x) => x.bindingConstraint === "available capital (new stakes)"),
  );
  const budget = allocateInjected(
    input({ candidates: four, limits: { ...POLICY_LIMITS, totalKellyBudget: 0.03 } }),
  );
  assert.ok(budget.totals.stakeUsd <= 300);
  assert.ok(
    budget.allocations.some((x) => x.bindingConstraint === "total Kelly budget (new stakes)"),
  );
});

void test("contract caps and the Kelly stake bind when they are the tightest", () => {
  const cap = allocateInjected(input({ candidates: [candidate({ capacityContracts: 40 })] }));
  assert.equal(cap.allocations[0].contracts, 40);
  assert.equal(cap.allocations[0].bindingConstraint, "conservative liquidity capacity");
  const venue = allocateInjected(
    input({
      existing: [pos({ contractId: "g1:home:yes:polymarket", contracts: 80, costUsd: 48 })],
      candidates: [candidate({ venuePositionLimit: 100, venueMaxContracts: 60 })],
    }),
  );
  assert.equal(venue.allocations[0].contracts, 20);
  assert.equal(venue.allocations[0].bindingConstraint, "venue position limit");
  const kelly = allocateInjected(
    input({ candidates: [candidate({ expectedReturn: edge(0.645) })] }),
  );
  assert.equal(kelly.allocations[0].bindingConstraint, "fractional Kelly stake");
  assert.ok(kelly.allocations[0].stakeUsd < 200);
});

void test("a weekly risk budget scales every new stake down until the conservative bad week fits", () => {
  const cs = ["g1", "g2", "b1", "h1"].map((eventId) => candidate({ eventId }));
  const free = allocateInjected(input({ candidates: cs }));
  // a synthetic, tighter policy: the committed one sets no weekly budget
  const limits = { ...POLICY_LIMITS, weeklyRiskBudgetPct: 0.04 };
  const a = allocateInjected(input({ candidates: cs, limits, settings: settingsFor(limits) }));
  assert.equal(a.status, "allocated");
  assert.ok(a.totals.stakeUsd < free.totals.stakeUsd);
  assert.ok(-a.comparison.proposed.badWeekConservativeUsd <= 400);
  assert.ok(a.allocations.every((x) => /weekly risk budget/.test(x.bindingConstraint)));
  const row = a.limits.find((l) => l.limit === "weekly risk budget");
  assert.ok(row?.ok && row.usedUsd <= 400);
  // a portfolio already over the budget gets no new stake
  const over = allocateInjected(
    input({
      candidates: cs,
      limits,
      settings: settingsFor(limits),
      existing: [pos({ eventId: "m1", outcome: "home", costUsd: 450, contracts: 1000 })],
    }),
  );
  assert.equal(over.status, "no_action");
  assert.equal(over.totals.stakeUsd, 0);
  assert.match(over.reasons[0], /leaves no room under the weekly risk budget/);
});

void test("the settings' no-trades mode and the policy's stop give no action", () => {
  const off = allocateInjected(
    input({ settings: settingsFor(POLICY_LIMITS, { mode: "no_trades" }) }),
  );
  assert.equal(off.status, "no_action");
  assert.match(off.reasons[0], /no-trades mode/);
  const stop = allocateInjected(
    input({ settings: settingsFor(POLICY_LIMITS, { policyStop: "risk policy: drawdown of 31%" }) }),
  );
  assert.deepEqual(stop.reasons, ["risk policy: drawdown of 31%"]);
  const floor = allocateInjected(input({ limits: { ...POLICY_LIMITS, capitalFloorUsd: 20_000 } }));
  assert.equal(floor.status, "no_action");
  assert.match(floor.leftOut[0].reason, /capital floor/);
});

void test("inputs that cannot be analysed are refused", () => {
  const mixed = allocateInjected(
    input({ existing: [pos({ accountType: "live", accountId: "live-1" })] }),
  );
  assert.equal(mixed.status, "refused");
  assert.match(mixed.reasons[0], /paper and live are never combined/);
  assert.equal(allocateInjected(input({ capitalUsd: 0 })).status, "refused");
  assert.equal(allocateInjected(input({ capitalUsd: Number.NaN })).status, "refused");
  const twice = allocateInjected(input({ candidates: [candidate(), candidate()] }));
  assert.equal(twice.status, "refused");
  assert.equal(twice.totals.stakeUsd, 0);
  assert.equal(allocateInjected(input({ candidates: [] })).reasons[0], "no candidates were given");
});
