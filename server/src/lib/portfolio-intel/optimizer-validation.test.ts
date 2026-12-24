import { test } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import type { Limits } from "../risk/policy.ts";
import { committedContext } from "./context.ts";
import {
  APPROVED,
  AS_OF,
  DAY,
  EVENTS,
  POLICY_LIMITS,
  calm,
  candidate,
  costsAt,
  edge,
  event,
  input,
  pos,
  settingsFor,
} from "./intel-fake.ts";
import {
  allocateInjected,
  sensitivityInjected,
  type AllocationAdvice,
  type OptimizerInput,
} from "./optimizer-internal.ts";
import { badWeekLossUsd, jointRisk } from "./scenario-risk.ts";
import type { IntelPosition } from "./types.ts";

const EPS = 1e-6;
const VENUES = ["polymarket", "kalshi"] as const;
const SIMULATIONS = 1500;

/** A seeded random instance: capital, limits, held positions and candidates. */
function instance(seed: number): OptimizerInput {
  const rand = seededRandom(seed);
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const whole = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const capitalUsd = Math.round(between(2000, 50_000));
  const limits: Limits & { policyVersion: number } = {
    ...POLICY_LIMITS,
    maxPctPerPosition: between(0.005, 0.04),
    maxPctPerGame: between(0.01, 0.05),
    maxPctPerTeam: between(0.01, 0.08),
    maxPctPerDay: between(0.02, 0.12),
    maxPctPerWeek: between(0.03, 0.2),
    maxPctNflExposure: between(0.05, 0.3),
    maxPctPerVenue: rand() < 0.5 ? between(0.02, 0.1) : null,
    totalKellyBudget: rand() < 0.8 ? between(0.02, 0.1) : null,
    weeklyRiskBudgetPct: rand() < 0.5 ? between(0.01, 0.08) : null,
  };
  const ids = EVENTS.map((e) => e.eventId);
  const existing = Array.from({ length: whole(0, 4) }, (_, k) => {
    const eventId = ids[whole(0, ids.length - 1)];
    const venue = VENUES[whole(0, 1)];
    return pos({
      id: `held-${String(k)}`,
      eventId,
      outcome: "home",
      venue,
      contractId: `${eventId}:home:yes:${venue}`,
      teamKey: `${eventId}:home`,
      contracts: 100,
      costUsd: Math.round(between(5, 0.02 * capitalUsd)),
      openedAt: AS_OF - whole(0, 10) * DAY,
    });
  });
  const candidates = Array.from({ length: whole(1, 7) }, (_, k) => {
    const eventId = ids[whole(0, ids.length - 1)];
    const venue = VENUES[whole(0, 1)];
    const outcome = rand() < 0.75 ? "home" : "away";
    const ask = Math.round(between(0.2, 0.8) * 100) / 100;
    return candidate({
      id: `c${String(k)}`,
      eventId,
      venue,
      outcome,
      contractId: `${eventId}:${outcome}:yes:${venue}`,
      teamKey: `${eventId}:${outcome}`,
      minContracts: whole(1, 20),
      capacityContracts: whole(0, 3000),
      venueMaxContracts: rand() < 0.3 ? whole(10, 500) : null,
      venuePositionLimit: rand() < 0.3 ? whole(50, 800) : null,
      liquidityLabel: rand() < 0.1 ? "thin" : "adequate",
      costs: costsAt(ask, whole(50, 20_000)),
      expectedReturn: rand() < 0.15 ? null : edge(Math.min(ask + between(-0.02, 0.15), 0.97)),
    });
  });
  return input({
    capitalUsd,
    availableUsd: Math.round(between(0, capitalUsd)),
    limits,
    settings: settingsFor(limits, { kellyFraction: between(0.1, 0.5) }),
    existing,
    candidates,
    risk: { simulations: SIMULATIONS },
  });
}

/** Every hard limit, recomputed here from the advice's own lines: not with the optimizer's checker. */
function assertWithinLimits(i: OptimizerInput, a: AllocationAdvice): void {
  const l = i.limits;
  const cap = i.capitalUsd;
  const lines = a.allocations;
  const held = (f: (p: IntelPosition) => boolean) =>
    i.existing.filter(f).reduce((s, p) => s + p.costUsd, 0);
  const added = (f: (x: (typeof lines)[number]) => boolean) =>
    lines.filter(f).reduce((s, x) => s + x.stakeUsd, 0);
  const total = added(() => true);
  for (const x of lines) {
    const c = i.candidates.find((k) => k.id === x.candidateId);
    assert.ok(c?.expectedReturn, "only candidates with an approved return are sized");
    assert.ok(Number.isInteger(x.contracts) && x.contracts >= c.minContracts);
    assert.ok(x.contracts <= c.capacityContracts);
    if (c.venueMaxContracts !== null) assert.ok(x.contracts <= c.venueMaxContracts);
    if (c.venuePositionLimit !== null) {
      const have = i.existing
        .filter((p) => p.contractId === c.contractId)
        .reduce((s, p) => s + p.contracts, 0);
      assert.ok(x.contracts + have <= c.venuePositionLimit);
    }
    assert.notEqual(c.liquidityLabel, "thin");
    assert.ok(x.expectedNetUsd.conservative > 0, "conservative net value after costs is positive");
    assert.ok(x.stakeUsd >= x.contracts * x.pricePerContract - 0.01 * x.contracts);
    assert.ok(
      held((p) => p.contractId === x.contractId) + x.stakeUsd <= l.maxPctPerPosition * cap + EPS,
    );
    assert.ok(
      held((p) => p.eventId === x.eventId) + added((y) => y.eventId === x.eventId) <=
        l.maxPctPerGame * cap + EPS,
      "per game, across venues",
    );
    assert.ok(
      held((p) => p.teamKey === c.teamKey) +
        added((y) => i.candidates.find((k) => k.id === y.candidateId)?.teamKey === c.teamKey) <=
        l.maxPctPerTeam * cap + EPS,
    );
    if (l.maxPctPerVenue !== null)
      assert.ok(
        held((p) => p.venue === x.venue) + added((y) => y.venue === x.venue) <=
          l.maxPctPerVenue * cap + EPS,
      );
    assert.ok(!i.existing.some((p) => p.eventId === x.eventId && p.outcome !== x.outcome));
  }
  assert.equal(new Set(lines.map((x) => x.eventId)).size, lines.length, "one exposure per event");
  if (lines.length === 0) return;
  const dayStart = Math.floor(i.asOf / DAY) * DAY;
  assert.ok(held((p) => p.openedAt >= dayStart) + total <= l.maxPctPerDay * cap + EPS);
  assert.ok(held((p) => p.openedAt >= i.asOf - 7 * DAY) + total <= l.maxPctPerWeek * cap + EPS);
  assert.ok(held(() => true) + total <= l.maxPctNflExposure * cap + EPS);
  if (l.totalKellyBudget !== null) assert.ok(total <= l.totalKellyBudget * cap + EPS);
  assert.ok(total <= i.availableUsd + EPS);
  assert.ok(Math.abs(total - a.totals.stakeUsd) < 0.005);
  if (l.weeklyRiskBudgetPct !== null) {
    const after: IntelPosition[] = [
      ...i.existing,
      ...lines.map((x) => ({
        id: `proposed:${x.candidateId}`,
        accountType: i.accountType,
        accountId: "proposed",
        venue: x.venue,
        contractId: x.contractId,
        eventId: x.eventId,
        outcome: x.outcome,
        side: x.side,
        teamKey: null,
        contracts: x.contracts,
        costUsd: x.stakeUsd,
        openedAt: i.asOf,
      })),
    ];
    // the policy's percentile and nothing the instance's own risk options could have changed
    const r = jointRisk(after, i.events, new Map(), {
      percentile: l.badWeekPercentile,
      simulations: SIMULATIONS,
    });
    assert.ok(badWeekLossUsd(r) <= l.weeklyRiskBudgetPct * cap + EPS, "weekly risk budget");
  }
}

void test("no allocation ever breaks a hard limit, over 300 seeded random instances", () => {
  let allocated = 0;
  const bindings = new Set<string>();
  for (let seed = 1; seed <= 300; seed += 1) {
    const i = instance(seed);
    const a = allocateInjected(i);
    assert.notEqual(a.status, "refused", `seed ${String(seed)}`);
    assert.ok(
      a.limits.every((x) => x.ok),
      `seed ${String(seed)}`,
    );
    assertWithinLimits(i, a);
    assert.equal(a.status === "allocated", a.allocations.length > 0);
    if (a.status === "allocated") allocated += 1;
    else assert.ok(a.reasons.length > 0, "no action always says why");
    for (const x of a.allocations) bindings.add(x.bindingConstraint.replace(/ \(.*$/, ""));
    assert.equal(
      a.allocations.length + a.leftOut.length,
      i.candidates.length,
      "every candidate is either sized or left out with a reason",
    );
  }
  // the property is not vacuous: most instances allocate, and many different limits bind
  assert.ok(allocated >= 150, `only ${String(allocated)} instances allocated`);
  assert.ok(bindings.size >= 8, [...bindings].sort().join(", "));
});

void test("without an approved signal every one of those instances recommends a stake of zero", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const a = allocateInjected(input({ ...instance(seed), eligibility: [] }));
    assert.equal(a.status, "no_action");
    assert.equal(a.totals.stakeUsd, 0);
    assert.deepEqual(a.allocations, []);
    assert.deepEqual(a.comparison.proposed, a.comparison.noAction);
  }
});

void test("under the committed policy, settings and list, with no response on, every one of them is no action", () => {
  const ctx = committedContext(AS_OF, calm());
  for (let seed = 1; seed <= 300; seed += 1) {
    const a = allocateInjected(input({ ...instance(seed), ...ctx }));
    assert.equal(a.status, "no_action", `seed ${String(seed)}: ${a.reasons.join("; ")}`);
    assert.deepEqual([a.totals.stakeUsd, a.allocations], [0, []]);
  }
});

void test("replay: the same inputs give byte-identical output, whatever order they arrive in", () => {
  for (const seed of [3, 17, 58, 121, 240]) {
    const i = instance(seed);
    const first = JSON.stringify(allocateInjected(i));
    assert.equal(JSON.stringify(allocateInjected(instance(seed))), first);
    const shuffled = input({
      ...i,
      candidates: [...i.candidates].reverse(),
      existing: [...i.existing].reverse(),
      events: [...i.events].reverse(),
    });
    assert.equal(JSON.stringify(allocateInjected(shuffled)), first);
  }
  // the default path count is the slate simulation's 20,000
  const full = input({ risk: {} });
  assert.equal(JSON.stringify(allocateInjected(full)), JSON.stringify(allocateInjected(full)));
});

void test("the advice is data only: nothing in it can be executed", () => {
  const a = allocateInjected(
    input({ candidates: ["g1", "g2", "b1"].map((eventId) => candidate({ eventId })) }),
  );
  assert.equal(a.status, "allocated");
  assert.equal(a.kind, "advisory");
  assert.equal(a.executable, false);
  assert.match(a.note, /Advisory analysis only/);
  // plain data: it survives a JSON round trip unchanged, so it holds no function and no handle
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  const keys: string[] = [];
  const walk = (x: unknown): void => {
    assert.notEqual(typeof x, "function");
    if (Array.isArray(x)) x.forEach(walk);
    else if (x !== null && typeof x === "object")
      for (const [k, v] of Object.entries(x)) {
        keys.push(k);
        walk(v);
      }
  };
  walk(a);
  const capability = /order|execut|submit|sign(?!al)|transaction|wallet|payload|calldata|nonce/i;
  assert.deepEqual(
    keys.filter((k) => k !== "executable" && capability.test(k)),
    [],
  );
});

void test("sensitivity: lower probabilities never raise the stake, and enough error removes it", () => {
  const i = input({
    candidates: [
      candidate({ eventId: "g1", expectedReturn: edge(0.66) }),
      candidate({ eventId: "g2", expectedReturn: edge(0.7) }),
      candidate({ eventId: "b1", expectedReturn: edge(0.655) }),
    ],
  });
  const s = sensitivityInjected(i, { shifts: [-0.1, -0.05, -0.02, -0.01, 0.01, 0.02, 0.05] });
  assert.equal(s.base.status, "allocated");
  const stakes = s.shifts.map((x) => x.stakeUsd);
  for (let k = 1; k < stakes.length; k += 1) assert.ok(stakes[k] >= stakes[k - 1] - EPS);
  assert.ok(stakes[2] <= s.base.stakeUsd && s.base.stakeUsd <= stakes[5]);
  // ten points lower, no candidate has an edge left after costs
  assert.deepEqual([s.shifts[0].status, s.shifts[0].stakeUsd], ["no_action", 0]);
  assert.ok(s.shifts[0].candidates.every((c) => c.contracts === 0 && c.change <= 0));
  // a thin edge moves a lot for one point; a stake held by a limit does not move at all
  const down = s.shifts[3].candidates;
  assert.ok((down.find((c) => c.candidateId === "b1-home-polymarket")?.change ?? 0) < 0);
  assert.equal(down.find((c) => c.candidateId === "g2-home-polymarket")?.change, 0);
  assert.ok((s.stakeLostPerPointDown ?? 0) > 0);
  // seeded noise: replayable, and it reports how often each candidate drops out
  assert.equal(JSON.stringify(sensitivityInjected(i)), JSON.stringify(sensitivityInjected(i)));
  assert.equal(s.noise.draws, 50);
  assert.ok(
    s.noise.minStakeUsd <= s.noise.meanStakeUsd && s.noise.meanStakeUsd <= s.noise.maxStakeUsd,
  );
  const thin = s.noise.candidates.find((c) => c.candidateId === "b1-home-polymarket");
  const solid = s.noise.candidates.find((c) => c.candidateId === "g2-home-polymarket");
  assert.ok((thin?.shareDropped ?? 0) > (solid?.shareDropped ?? 1));
});

void test("no shift of the probabilities can create a stake without an approved signal", () => {
  const none = sensitivityInjected(input({ eligibility: [] }), {
    shifts: [0.05, 0.2],
    draws: 20,
  });
  assert.equal(none.base.stakeUsd, 0);
  assert.ok(none.shifts.every((x) => x.status === "no_action" && x.stakeUsd === 0));
  assert.equal(none.noise.shareWithNoStake, 1);
  assert.equal(none.stakeLostPerPointDown, null);
  const consensus = sensitivityInjected(
    input({ candidates: [candidate({ expectedReturn: null })] }),
    {
      shifts: [0.2],
      draws: 5,
    },
  );
  assert.equal(consensus.shifts[0].stakeUsd, 0);
  assert.equal(consensus.noise.maxStakeUsd, 0);
});

void test("with insufficient data the optimizer does nothing and says what is missing", () => {
  const cases: [string, Partial<OptimizerInput>, RegExp][] = [
    ["no candidates", { candidates: [] }, /no candidates were given/],
    ["no events", { events: [] }, /see each one's reason/],
    ["no probabilities", { events: [event("g1", "nfl", null)] }, /see each one's reason/],
    ["no approved list", { eligibility: [] }, /no approved signal/],
    [
      "no fee schedule",
      { candidates: [candidate({ costs: costsAt(0.6, 20_000, null) })] },
      /could be sized within the limits/,
    ],
    ["no capital available", { availableUsd: 0 }, /could be sized within the limits/],
  ];
  for (const [name, over, why] of cases) {
    const a = allocateInjected(input(over));
    assert.equal(a.status, "no_action", name);
    assert.equal(a.totals.stakeUsd, 0, name);
    assert.match(a.reasons.join(" "), why, name);
  }
  assert.deepEqual(APPROVED.length, 1);
});
