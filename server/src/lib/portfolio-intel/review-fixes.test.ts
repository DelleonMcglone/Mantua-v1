/**
 * Regression tests for the PR #576 review findings PI-1 to PI-14
 * (docs/ops/testing/pr-576-review.md, section 2). Each test is named for
 * its finding and fails on the code as reviewed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Balances } from "../ledger/balances.ts";
import type { CostResult } from "../costs/types.ts";
import { parseEligibility } from "../ev/signal.ts";
import { markPosition } from "../ledger/mark.ts";
import type { LedgerPosition } from "../ledger/types.ts";
import { limitsAt } from "../risk/policy.ts";
import { sizingWith, type ActiveResponse } from "../risk/responses.ts";
import { analyzeChange, analyzeChangeInjected, applyChange } from "./change-analysis.ts";
import { hardLimits, unevaluatedLimits, violations } from "./constraints.ts";
import { committedContext, isCommitted, isTestKitObject } from "./context.ts";
import { dependencyModel, eventGroups, fallbackRhoOf } from "./dependency.ts";
import {
  APPROVED,
  AS_OF,
  CAPITAL,
  DAY,
  EVENTS,
  KICKOFF,
  POLICY_LIMITS,
  analysisInput,
  candidate,
  candidateRequest,
  contextFor,
  costsAt,
  edge,
  eligibilityDoc,
  event,
  input,
  loader,
  model,
  pos,
  request,
  settingsFor,
} from "./intel-fake.ts";
import {
  MAX_DRAWS,
  NO_SIGNAL_REASON,
  allocateFrom,
  allocateInjected,
  resolveInput,
  sensitivityFrom,
  sensitivityInjected,
  type AllocationRequest,
} from "./optimizer-internal.ts";
import * as publicSurface from "./optimizer.ts";
import { optimizeAllocation } from "./optimizer.ts";
import { buildPortfolioView, markKey } from "./portfolio-view.ts";
import { MAX_SIMULATIONS, MIN_SIMULATIONS, badWeekLossUsd, jointRisk } from "./scenario-risk.ts";
import { probabilitySensitivity } from "./sensitivity.ts";
import * as sensitivitySurface from "./sensitivity.ts";

const HOUR = 3_600_000;
const SIMS = { simulations: 4000 };
const four = () => ["g1", "g2", "b1", "h1"].map((eventId) => candidate({ eventId }));
const at = (kickoffMs: number | null) => EVENTS.map((e) => ({ ...e, kickoffMs }));

/** The costs module's estimate with a made-up cost on top of the fill that is not a fee. */
const withOther =
  (ask: number, other: (n: number) => number) =>
  (n: number): CostResult => {
    const k = costsAt(ask)(n);
    if (!k.available) return k;
    const usd = other(n);
    return {
      ...k,
      components: [
        ...k.components,
        { name: "delay", usd, perContract: usd / n, inFillPrice: false, note: "synthetic" },
      ],
      totalUsd: k.totalUsd + usd,
      subtractUsd: k.subtractUsd + usd,
      subtractPerContract: k.subtractPerContract + usd / n,
    };
  };

// ---------------------------------------------------------------- PI-1

void test("PI-1: the entry point reads eligibility, limits and settings itself and ignores any a caller sends", async () => {
  const calls: string[] = [];
  // everything the old entry point trusted, sent by the caller: an approving list, loose limits,
  // sized settings, risk options, and a candidate declaring its own approved return
  const hostile = {
    ...request({
      candidates: [{ ...candidateRequest(), expectedReturn: edge(0.7) } as never],
      loadSignal: loader({}, calls),
    }),
    eligibility: APPROVED,
    limits: { ...POLICY_LIMITS, maxPctPerPosition: 1, maxPctPerGame: 1 },
    settings: settingsFor(POLICY_LIMITS),
    risk: { percentile: 5, simulations: 1 },
  } as AllocationRequest;
  const a = await optimizeAllocation(hostile);
  assert.equal(a.status, "no_action");
  assert.deepEqual(a.reasons, [NO_SIGNAL_REASON]);
  assert.equal(a.totals.stakeUsd, 0);
  assert.deepEqual(a.allocations, []);
  assert.equal(a.policyVersion, limitsAt(AS_OF).policyVersion);
  // the committed list approves nothing, so the loader is never asked
  assert.deepEqual(calls, []);
  // the same holds for the sensitivity analysis
  const s = await probabilitySensitivity(hostile, { shifts: [0.2], draws: 3 });
  assert.deepEqual([s.base.status, s.base.stakeUsd, s.noise.maxStakeUsd], ["no_action", 0, 0]);
  assert.ok(s.shifts.every((x) => x.stakeUsd === 0));
});

/** Every source file under server/src, as a path from it. */
const sources = (): { path: string; text: string }[] => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  return (readdirSync(src, { recursive: true }) as string[])
    .filter((f) => /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(f))
    .map((f) => ({ path: f.split("\\").join("/"), text: readFileSync(`${src}${f}`, "utf8") }));
};
const DIR = "lib/portfolio-intel/";
const KIT = `${DIR}intel-fake.ts`;
const isTest = (p: string): boolean => /\.test\.[cm]?tsx?$/.test(p);

void test("PI-1 (R1): only tests and the test kit can reach an injectable form, and the directory reads no environment", () => {
  assert.deepEqual(Object.keys(publicSurface).sort(), [
    "METHOD",
    "NO_SIGNAL_REASON",
    "optimizeAllocation",
    "summaryOf",
  ]);
  assert.deepEqual(Object.keys(sensitivitySurface).sort(), [
    "DEFAULT_SHIFTS",
    "MAX_DRAWS",
    "MAX_SHIFTS",
    "SENSITIVITY_SEED",
    "probabilitySensitivity",
  ]);
  const all = sources();
  assert.ok(all.length > 500, "the scan sees the whole of server/src");
  const production = all.filter((f) => !isTest(f.path) && f.path !== KIT);
  const naming = (re: RegExp) =>
    production
      .filter((f) => re.test(f.text))
      .map((f) => f.path)
      .sort();
  /** An import of the file in any form: `from "…"`, `import "…"`, `import("…")`, `require("…")`, with any quote. */
  const specifier = (name: string) =>
    new RegExp(`(from|import|require)\\s*\\(?\\s*["'\`][^"'\`\\n]*${name}`);
  // the kit: imported by no file that is not a test, anywhere
  assert.deepEqual(naming(specifier("intel-fake")), []);
  // the engine file: imported by the two entry points and by nothing else, anywhere
  assert.deepEqual(naming(specifier("optimizer-internal")), [
    `${DIR}optimizer.ts`,
    `${DIR}sensitivity.ts`,
  ]);
  // the registration function: defined in context.ts, called only by the kit
  assert.deepEqual(
    // the bare token, wherever it stands: a call, an import, a namespace member, a destructuring, a comment
    naming(/registerForTestKit/),
    [`${DIR}context.ts`],
  );
  assert.match(all.find((f) => f.path === KIT)?.text ?? "", /registerForTestKit\(/);
  // and context.ts is re-exported by no production file, so the function has no second name
  assert.deepEqual(naming(/export\s*\*[^;]*context(\.ts)?["'`]/), []);
  // the injectable forms are defined in two files and named in no other production file
  assert.deepEqual(naming(/allocateInjected|sensitivityInjected|analyzeChangeInjected/), [
    `${DIR}change-analysis.ts`,
    `${DIR}optimizer-internal.ts`,
  ]);
  // no file of the directory, tests and kit included, reads the environment
  const needles = [
    ["process", "env"].join("."),
    ["process", "["].join(""),
    ["NODE", "ENV"].join("_"),
  ];
  assert.deepEqual(
    all
      .filter((f) => f.path.startsWith(DIR) && needles.some((n) => f.text.includes(n)))
      .map((f) => f.path),
    [],
  );
});

void test("PI-1 (R1): an injectable form runs only on what the test kit registered", async () => {
  const made = contextFor(eligibilityDoc());
  // the same objects, copied by hand: not registered, so refused
  const copied = { ...made };
  const copiedInput = { ...input() };
  assert.throws(() => allocateInjected(copiedInput), /only on an object the test kit registered/);
  assert.throws(
    () => sensitivityInjected(copiedInput),
    /only on an object the test kit registered/,
  );
  await assert.rejects(allocateFrom(request(), copied), /test kit registered/);
  await assert.rejects(resolveInput(request(), copied), /test kit registered/);
  await assert.rejects(sensitivityFrom(request(), copied), /test kit registered/);
  // not even the committed context may be run with a test-only option
  await assert.rejects(resolveInput(request(), committedContext(AS_OF, []), SIMS), /test kit/);
  assert.throws(
    () =>
      analyzeChangeInjected({
        accountType: "paper",
        capitalUsd: CAPITAL,
        current: [],
        change: { add: [], reduce: [] },
        events: EVENTS,
        limits: POLICY_LIMITS,
      }),
    /only on an input the test kit registered/,
  );
  // registered, they run
  assert.equal(allocateInjected(input()).status, "allocated");
  assert.equal((await allocateFrom(request(), made, SIMS)).status, "allocated");
  assert.equal(isTestKitObject(made), true);
  assert.equal(isTestKitObject(copied), false);
  assert.equal(isTestKitObject(committedContext(AS_OF, [])), false);
  // and the entry point answers from the committed files
  assert.equal((await optimizeAllocation(request())).status, "no_action");
  // the committed context is marked and frozen; a hand-made one is not committed
  const ctx = committedContext(AS_OF, []);
  assert.equal(isCommitted(ctx), true);
  assert.equal(isCommitted(made), false);
  assert.equal(isCommitted({ ...ctx }), false);
  assert.throws(() => {
    (ctx as { eligibility: unknown }).eligibility = APPROVED;
  }, TypeError);
  assert.throws(() => {
    (ctx.settings as { mode: string }).mode = "sized";
  }, TypeError);
});

void test("PI-1: the decision time comes from as_of and the event's kickoff, never from a label", async () => {
  // a list that approves the signal for "early" only
  const ctx = contextFor(eligibilityDoc());
  const run = (kickoffMs: number | null, asOf = AS_OF) =>
    allocateFrom(request({ asOf, events: at(kickoffMs) }), ctx, SIMS);
  // two days before kickoff is early: the gate opens, so the cases below are not vacuous
  const early = await run(KICKOFF);
  assert.equal(early.status, "allocated");
  assert.equal(early.allocations[0].approvedSignal, "synthetic-model@v1");
  // P(home) 0.70 with the samples' 25th percentile 0.685
  assert.equal(early.allocations[0].centralProbability, 0.7);
  assert.equal(early.allocations[0].conservativeProbability, 0.685);
  for (const [name, kickoff] of [
    ["an hour before kickoff", AS_OF + HOUR],
    ["a day before kickoff", AS_OF + 20 * HOUR],
    ["at kickoff", AS_OF],
    ["after kickoff", AS_OF - DAY],
    ["no kickoff on the event", null],
  ] as const) {
    const a = await run(kickoff);
    assert.equal(a.status, "no_action", name);
    assert.equal(a.totals.stakeUsd, 0, name);
    assert.deepEqual(a.reasons, [NO_SIGNAL_REASON], name);
  }
  // the engine's own check: a candidate declaring "early" an hour before kickoff, or after it, is not approved
  for (const kickoff of [AS_OF + HOUR, AS_OF - DAY, null]) {
    const a = allocateInjected(
      input({
        events: at(kickoff),
        eligibility: [{ ...APPROVED[0], decision: "early" }],
        candidates: [candidate({ settlesAt: AS_OF - 1000, expectedReturn: edge(0.7) })],
      }),
    );
    assert.equal(a.status, "no_action");
    assert.equal(a.totals.stakeUsd, 0);
    assert.match(a.leftOut[0].reason, /no approved signal \(D-163\)/);
  }
});

void test("PI-1: a list that fails the eligibility module's checks approves nothing", async () => {
  const cases: [string, unknown][] = [
    ["a hand-built list, not the document", APPROVED],
    ["integrity not clean", eligibilityDoc({ integrity: "leak found" })],
    ["vault verdict not in favour", eligibilityDoc({ vaultVerdict: "market is more reliable" })],
    ["no vault verdict", eligibilityDoc({ vaultVerdict: null })],
    ["the market itself", eligibilityDoc({ kind: "market" })],
    ["no segment", eligibilityDoc({ segments: [] })],
    ["approved count does not match", eligibilityDoc({}, 0)],
    ["not approved", eligibilityDoc({ status: "not approved" }, 0)],
    ["the baseline", eligibilityDoc({ signal: "market consensus" }, 0)],
    ["a segment other than all", eligibilityDoc({ segments: ["regular"] })],
  ];
  for (const [name, doc] of cases) {
    const calls: string[] = [];
    const a = await allocateFrom(request({ loadSignal: loader({}, calls) }), contextFor(doc), SIMS);
    assert.equal(a.status, "no_action", name);
    assert.equal(a.totals.stakeUsd, 0, name);
    assert.deepEqual(calls, [], name);
  }
  assert.deepEqual(parseEligibility(APPROVED), []);
});

void test("PI-1: probabilities come only from the eligibility module's checked loader output", async () => {
  const ctx = contextFor(eligibilityDoc());
  const bad: [string, Partial<AllocationRequest>][] = [
    ["no loader", { loadSignal: undefined as never }],
    ["another signal's forecast", { loadSignal: loader({ signal: "another-model" }) }],
    ["another version", { loadSignal: loader({ version: "v2" }) }],
    ["no evidence", { loadSignal: loader({ evidence: false }) }],
    ["the consensus passed off as a signal", { loadSignal: loader({ source: "consensus" }) }],
    ["a forecast from after as_of", { loadSignal: loader({ asOf: AS_OF + 1 }) }],
    ["a forecast from another decision time", { loadSignal: loader({ asOf: KICKOFF - 1 }) }],
    ["a probability above one", { loadSignal: loader({ pHome: 1.2 }) }],
    ["no samples", { loadSignal: loader({ samples: [] }) }],
    ["a sample that is not a number", { loadSignal: loader({ samples: [0.7, Number.NaN] }) }],
    ["a loader that throws", { loadSignal: () => Promise.reject(new Error("down")) }],
    // a return the caller declares on the candidate is never used, with or without a loader
    [
      "a declared return and no loader",
      {
        loadSignal: undefined as never,
        candidates: [{ ...candidateRequest(), expectedReturn: edge(0.95) } as never],
      },
    ],
    [
      "a declared return and a loader that finds nothing",
      {
        loadSignal: () => Promise.resolve(null),
        candidates: [{ ...candidateRequest(), expectedReturn: edge(0.95) } as never],
      },
    ],
    // P(home) says nothing about a draw, or about a contract with its own payout rule
    ["a three-outcome event", { candidates: [candidateRequest({ eventId: "m1" })] }],
    ["a draw", { candidates: [candidateRequest({ eventId: "m1", outcome: "draw" })] }],
    ["its own payout rule", { candidates: [candidateRequest({ payoutBy: { home: 0.5 } })] }],
  ];
  for (const [name, over] of bad) {
    const a = await allocateFrom(request(over), ctx, SIMS);
    assert.equal(a.status, "no_action", name);
    assert.equal(a.totals.stakeUsd, 0, name);
    assert.deepEqual(a.reasons, [NO_SIGNAL_REASON], name);
  }
  // the away side and the NO side are one minus P(home), with the percentiles taken on that side
  const sides = await resolveInput(
    request({
      candidates: [
        candidateRequest({ id: "away", outcome: "away" }),
        candidateRequest({ id: "no", side: "no" }),
        candidateRequest({ id: "home" }),
      ],
    }),
    ctx,
  );
  const by = Object.fromEntries(sides.candidates.map((c) => [c.id, c.expectedReturn]));
  assert.deepEqual(
    [by["home"]?.pCentral, by["home"]?.p25, by["home"]?.decision, by["home"]?.segment],
    [0.7, 0.685, "early", "all"],
  );
  for (const id of ["away", "no"]) {
    assert.ok(Math.abs((by[id]?.pCentral ?? 0) - 0.3) < 1e-12);
    assert.ok(Math.abs((by[id]?.p25 ?? 0) - 0.285) < 1e-12);
    assert.ok((by[id]?.p10 ?? 1) <= (by[id]?.p25 ?? 0));
  }
});

// ---------------------------------------------------------------- PI-2

void test("PI-2: no risk option changes the policy's percentile, and the weekly budget holds at it", () => {
  const limits = { ...POLICY_LIMITS, weeklyRiskBudgetPct: 0.02 };
  const base = { candidates: four(), limits, settings: settingsFor(limits) };
  const honest = allocateInjected(input(base));
  assert.equal(honest.status, "allocated");
  const budgetUsd = 0.02 * CAPITAL;
  for (const risk of [
    { percentile: 5 },
    { percentile: 1 },
    { percentile: 0.5 },
    { fallbackRho: 0 },
    { fallbackRho: -1 },
  ]) {
    const a = allocateInjected(input({ ...base, risk: { ...SIMS, ...risk } }));
    assert.equal(JSON.stringify(a), JSON.stringify(honest), JSON.stringify(risk));
  }
  // one path is raised to the floor, not obeyed
  const one = allocateInjected(input({ ...base, risk: { simulations: 1 } }));
  const floor = allocateInjected(input({ ...base, risk: { simulations: MIN_SIMULATIONS } }));
  assert.equal(JSON.stringify(one), JSON.stringify(floor));
  for (const a of [honest, one]) {
    // recomputed here at the policy's percentile and the default number of paths
    const added = a.allocations.map((x) =>
      pos({ eventId: x.eventId, contracts: x.contracts, costUsd: x.stakeUsd }),
    );
    const real = badWeekLossUsd(jointRisk(added, EVENTS, new Map(), { percentile: 0.05 }));
    assert.ok(real <= budgetUsd * 1.05, `bad week ${String(real)} over ${String(budgetUsd)}`);
    assert.ok(a.totals.stakeUsd <= budgetUsd * 1.05);
    const row = a.limits.find((l) => l.limit === "weekly risk budget");
    assert.ok(row?.ok && row.usedUsd <= budgetUsd);
  }
  // the same in the change analysis: only the seed is read
  const change = { add: [pos({ id: "n", eventId: "g2", costUsd: 100 })], reduce: [] };
  const plain = {
    accountType: "paper" as const,
    capitalUsd: CAPITAL,
    current: [pos({ id: "h", eventId: "g1" })],
    change,
    events: EVENTS,
    asOf: AS_OF,
  };
  const forced = analyzeChange({
    ...plain,
    risk: { percentile: 0.5, simulations: 1, fallbackRho: 0 } as never,
  });
  // R3: the percentile is read from the policy inside; a caller's own "limits" are not read
  const b1 = pos({ id: "b1x", eventId: "b1", outcome: "home", costUsd: 55 });
  const h1 = pos({ id: "h1x", eventId: "h1", outcome: "home", costUsd: 50 });
  const two = { ...plain, current: [b1, h1], change: { add: [], reduce: [] } };
  const read = analyzeChange(two);
  const spoofed = analyzeChange({
    ...two,
    limits: { ...POLICY_LIMITS, badWeekPercentile: 0.5, drawdownResponses: [] },
  } as never);
  assert.equal(JSON.stringify(spoofed), JSON.stringify(read));
  assert.ok(read.ok);
  assert.equal(read.current.tail.percentile, limitsAt(AS_OF).badWeekPercentile);
  assert.ok(
    read.current.tail.badWeekLossUsd >= 100,
    "both positions lose in the policy's bad week",
  );
  // the same portfolio at a median "bad week", which only the test kit can ask for, loses far less
  const median = analyzeChangeInjected(
    analysisInput({
      accountType: "paper",
      capitalUsd: CAPITAL,
      current: [b1, h1],
      change: { add: [], reduce: [] },
      events: EVENTS,
      limits: { ...POLICY_LIMITS, badWeekPercentile: 0.5 },
    }),
  );
  assert.ok(median.ok);
  assert.ok(median.current.tail.badWeekLossUsd < read.current.tail.badWeekLossUsd);
  // without a time there is no policy in force to read
  const timeless = analyzeChange({ ...two, asOf: Number.NaN });
  assert.equal(timeless.ok, false);
  assert.match(timeless.reason, /as_of is not a time/);
  assert.equal(JSON.stringify(forced), JSON.stringify(analyzeChange(plain)));
  assert.notEqual(
    JSON.stringify(analyzeChange({ ...plain, risk: { seed: 9 } })),
    JSON.stringify(analyzeChange(plain)),
  );
});

void test("PI-2: a percentile outside (0, 0.5] is refused, and paths and the fallback correlation have floors", () => {
  const ps = [pos({ eventId: "g1" }), pos({ eventId: "b1" })];
  for (const percentile of [0, -0.05, 0.51, 1, 5, Number.NaN, Infinity, undefined, "0.05"])
    assert.throws(
      () => jointRisk(ps, EVENTS, new Map(), { percentile: percentile as never }),
      /bad-week percentile must be a number above 0 and at most 0\.5/,
      String(percentile),
    );
  assert.equal(jointRisk(ps, EVENTS, new Map(), { percentile: 0.5 }).percentile, 0.5);
  const few = jointRisk(ps, EVENTS, new Map(), { percentile: 0.05, simulations: 1 });
  assert.equal(few.simulations, MIN_SIMULATIONS);
  for (const simulations of [MAX_SIMULATIONS + 1, 1500.5, Number.NaN, Infinity])
    assert.throws(
      () => jointRisk(ps, EVENTS, new Map(), { percentile: 0.05, simulations }),
      /number of simulated paths/,
    );
  assert.throws(() => jointRisk(ps, EVENTS, new Map(), { percentile: 0.05, seed: 1.5 }), /seed/);
  // the fallback correlation can be raised, never lowered below the default
  assert.equal(
    jointRisk(ps, EVENTS, new Map(), { percentile: 0.05, fallbackRho: 0 }).fallbackRho,
    0.1,
  );
  assert.equal(
    jointRisk(ps, EVENTS, new Map(), { percentile: 0.05, fallbackRho: 0.4 }).fallbackRho,
    0.4,
  );
  for (const fallbackRho of [-1, 1.5, Number.NaN])
    assert.throws(
      () => jointRisk(ps, EVENTS, new Map(), { percentile: 0.05, fallbackRho }),
      /fallback correlation/,
    );
  // a policy whose own percentile is unusable sizes nothing and analyses nothing
  for (const badWeekPercentile of [0, 0.9, Number.NaN]) {
    const limits = { ...POLICY_LIMITS, badWeekPercentile };
    const a = allocateInjected(input({ limits }));
    assert.equal(a.status, "refused");
    assert.match(a.reasons[0], /bad-week percentile/);
    assert.deepEqual(a.allocations, []);
    const c = analyzeChangeInjected(
      analysisInput({
        accountType: "paper",
        capitalUsd: CAPITAL,
        current: ps,
        change: { add: [], reduce: [] },
        events: EVENTS,
        limits,
      }),
    );
    assert.equal(c.ok, false);
    assert.match(c.reason, /bad-week percentile/);
  }
});

// ---------------------------------------------------------------- PI-3

void test("PI-3: the committed context applies the policy's active responses, and they are required", async () => {
  const none = committedContext(AS_OF, []);
  assert.equal(none.settings.policyStop, undefined);
  const cut: ActiveResponse = {
    response: "reduce_kelly",
    because: "drawdown 12% passed the 10% level",
    kellyMultiplier: 0.5,
  };
  const stop: ActiveResponse = {
    response: "stop_actionable",
    because: "the daily loss limit is breached",
  };
  const reduced = committedContext(AS_OF, [cut]);
  assert.equal(reduced.settings.kellyFraction, none.settings.kellyFraction * 0.5);
  assert.match(reduced.settings.policyResponse ?? "", /Kelly fraction × 0\.5: drawdown 12%/);
  const stopped = committedContext(AS_OF, [cut, stop]);
  assert.match(stopped.settings.policyStop ?? "", /risk policy: the daily loss limit is breached/);
  assert.equal(stopped.settings.kellyFraction, none.settings.kellyFraction * 0.5);
  // missing or malformed responses: no context, and the entry point refuses rather than run without them
  const malformed: unknown[] = [
    undefined,
    null,
    {},
    [{ response: "loosen", because: "x" }],
    [{ response: "reduce_kelly", because: "x", kellyMultiplier: Number.NaN }],
    [{ response: "reduce_kelly", because: "x", kellyMultiplier: 4 }],
    [{ response: "stop_actionable" }],
    [null],
    // R6: a reduction with no multiplier would be applied as no reduction at all
    [{ response: "reduce_kelly", because: "drawdown 12% passed the 10% level" }],
  ];
  for (const rs of malformed) {
    assert.throws(() => committedContext(AS_OF, rs as never), /response/);
    const a = await optimizeAllocation(request({ responses: rs as never }));
    assert.equal(a.status, "refused");
    assert.match(a.reasons[0], /could not be read, so nothing is sized/);
    assert.deepEqual(a.allocations, []);
    // the sensitivity analysis refuses the same way: a refusal with the reason, not a throw
    const sens = await probabilitySensitivity(request({ responses: rs as never }));
    assert.equal(sens.base.status, "refused");
    assert.match(sens.reasons[0], /could not be read, so nothing is analysed/);
    assert.deepEqual([sens.base.stakeUsd, sens.shifts, sens.noise.maxStakeUsd], [0, [], 0]);
  }
  assert.throws(() => committedContext(Number.NaN, []), /as_of/);
  // and the responses bind in the engine exactly as sizing applies them
  const version = {
    version: 1,
    validFrom: 0,
    setBy: "test",
    reason: "test",
    settings: settingsFor(POLICY_LIMITS),
  };
  const thin = { candidates: [candidate({ expectedReturn: edge(0.645) })] };
  const full = allocateInjected(input(thin));
  const half = allocateInjected(input({ ...thin, settings: sizingWith(version, [cut]).settings }));
  assert.equal(full.allocations[0].bindingConstraint, "fractional Kelly stake");
  assert.ok(half.allocations[0].contracts <= Math.ceil(full.allocations[0].contracts / 2));
  const halted = allocateInjected(input({ settings: sizingWith(version, [stop]).settings }));
  assert.equal(halted.status, "no_action");
  assert.deepEqual(halted.reasons, [
    "risk policy: the daily loss limit is breached; no new positions are sized",
  ]);
});

void test("PI-3: a policy limit the checker cannot evaluate makes the optimizer refuse", () => {
  // the committed policy sets none of them, so today's answer is no action, not a refusal
  assert.deepEqual(unevaluatedLimits(limitsAt(AS_OF)), []);
  assert.deepEqual(unevaluatedLimits(committedContext(AS_OF, []).limits), []);
  // an unknown key that is null sets nothing
  assert.deepEqual(unevaluatedLimits({ ...POLICY_LIMITS, maxPctPerLeague: null } as never), []);
  const cases = [
    [{ maxPctPerFactor: 0.2 }, "maximum per factor"],
    [{ maxPctPerSignal: 0.2 }, "maximum per signal"],
    [{ maxPctPerSettlementSource: 0.5 }, "maximum per settlement source"],
    [{ maxPctPerSignal: undefined as never }, "maximum per signal"],
    // R7: a limit the policy gains later, which nobody has listed as evaluated, is not skipped
    [{ maxPctPerLeague: 0.1 }, "maxPctPerLeague (a limit this optimizer does not know)"],
    [{ maxOpenPositions: 0 }, "maxOpenPositions (a limit this optimizer does not know)"],
    // a key that shares a name with something on Object.prototype is still an unknown limit
    [{ toString: 0.1 }, "toString (a limit this optimizer does not know)"],
    [{ constructor: 0.1 }, "constructor (a limit this optimizer does not know)"],
    [
      { concentration: { ...POLICY_LIMITS.concentration, league: 0.3 } },
      "concentration.league (a limit this optimizer does not know)",
    ],
  ] as const;
  for (const [over, name] of cases) {
    const limits = { ...POLICY_LIMITS, ...over };
    assert.deepEqual(unevaluatedLimits(limits), [name]);
    const a = allocateInjected(input({ limits }));
    assert.equal(a.status, "refused", name);
    assert.ok(a.reasons[0].includes(`cannot evaluate (${name})`), a.reasons[0]);
    assert.deepEqual(a.allocations, []);
    assert.equal(a.totals.stakeUsd, 0);
    // the checker itself fails any new stake under such a policy, and passes none
    const rows = hardLimits({
      asOf: AS_OF,
      capitalUsd: CAPITAL,
      availableUsd: CAPITAL,
      existing: [],
      added: [pos({ costUsd: 1 })],
      limits,
    });
    assert.deepEqual(
      violations(rows).map((r) => r.limit),
      [name],
    );
    const idle = hardLimits({
      asOf: AS_OF,
      capitalUsd: CAPITAL,
      availableUsd: CAPITAL,
      existing: [pos()],
      added: [],
      limits,
    });
    assert.deepEqual(violations(idle), []);
  }
  // limits that are not numbers are refused, not compared
  const nan = allocateInjected(input({ limits: { ...POLICY_LIMITS, maxPctPerVenue: Number.NaN } }));
  assert.equal(nan.status, "refused");
  assert.match(nan.reasons[0], /maxPctPerVenue is not a number/);
});

// ---------------------------------------------------------------- PI-4

void test("PI-4: unbounded caps, throwing costs and unbounded counts are refused, not run", () => {
  let calls = 0;
  const counted = (n: number): CostResult => {
    calls += 1;
    if (calls > 10_000) throw new Error("the size search did not end");
    return costsAt(0.6)(n);
  };
  const caps = allocateInjected(
    input({
      candidates: [
        candidate({ id: "inf", eventId: "g1", capacityContracts: Infinity, costs: counted }),
        candidate({ id: "nan", eventId: "g2", capacityContracts: Number.NaN }),
        candidate({ id: "neg", eventId: "b1", capacityContracts: -5 }),
        candidate({ id: "half", eventId: "h1", minContracts: 2.5 }),
      ],
    }),
  );
  assert.equal(caps.status, "no_action");
  assert.equal(calls, 0);
  const why = Object.fromEntries(caps.leftOut.map((x) => [x.candidateId, x.reason]));
  assert.match(why["inf"], /liquidity capacity is not a finite number/);
  assert.match(why["nan"], /liquidity capacity is not a finite number/);
  assert.match(why["neg"], /liquidity capacity is not a finite number/);
  assert.match(why["half"], /smallest size is not a whole number/);
  // a costs estimate that throws is a size that cannot be priced, not a crash
  const thrown = allocateInjected(
    input({
      candidates: [
        candidate({
          costs: () => {
            throw new Error("book unavailable");
          },
        }),
      ],
    }),
  );
  assert.equal(thrown.status, "no_action");
  assert.equal(thrown.leftOut[0].reason, "the costs module cannot price its smallest size");
  // too many paths: nothing is sized
  const paths = allocateInjected(input({ risk: { simulations: MAX_SIMULATIONS + 1 } }));
  assert.equal(paths.status, "refused");
  assert.match(paths.reasons[0], /number of simulated paths/);
  // the sensitivity analysis bounds its own work
  for (const o of [
    { draws: MAX_DRAWS + 1 },
    { draws: -1 },
    { draws: 2.5 },
    { draws: Infinity },
    { shifts: Array.from({ length: 51 }, () => 0.01) },
    { shifts: [Number.NaN] },
    { noiseSd: Number.NaN },
    { noiseSd: 3 },
    { seed: 1.5 },
  ])
    assert.throws(() => sensitivityInjected(input(), o), RangeError, JSON.stringify(o));
});

// ---------------------------------------------------------------- PI-5

void test("PI-5: a mark is used only for the position it was built for", () => {
  const T = AS_OF;
  const lp = (accountId: string, quantity: number): LedgerPosition => ({
    accountId,
    venue: "polymarket",
    contractId: "c1",
    side: "long",
    quantity,
    averageCost: 0.5,
    costBasis: quantity * 0.5,
    lotMethod: "fifo",
    openedAt: T - DAY,
    status: "open",
    realized: 0,
    inconsistent: false,
    links: null,
  });
  const bal = (accountId: string, cash: number, lockedInPositions: number): Balances => ({
    accountId,
    accountType: "live",
    venue: "polymarket",
    currency: "USD",
    asOf: T,
    cash,
    lockedInOrders: 0,
    lockedInPositions,
    pendingSettlement: 0,
    available: cash,
    usdRate: { currency: "USD", usd: 1, source: "dollars", at: T },
    cashUsd: cash,
    availableUsd: cash,
    estimatedFees: 0,
  });
  const markOf = (p: LedgerPosition, proceeds: number) =>
    markPosition({
      position: p,
      asOf: T,
      marketStatus: "open",
      stale: false,
      staleReasons: [],
      quote: { at: T, mid: 0.6, proceeds, filled: p.quantity, fee: 0 },
      lastGood: null,
      payout: null,
    });
  const small = lp("A", 10);
  const large = lp("B", 1000);
  const view = (marks: Map<string, ReturnType<typeof markOf>>) => {
    const v = buildPortfolioView({
      accountType: "live",
      asOf: T,
      balances: [bal("A", 100, 5), bal("B", 100, 500)],
      positions: [small, large],
      marks,
    });
    if (!v.ok) throw new Error(v.reason);
    return v;
  };
  // the mark built for A's 10 contracts, keyed by contract alone as the ledger keys them
  const shared = view(new Map([["c1", markOf(small, 6)]]));
  const b = shared.positions.find((p) => p.accountId === "B");
  assert.deepEqual([b?.basis, b?.valueUsd, b?.costUsd], ["cost (no mark)", 500, 500]);
  assert.deepEqual(b?.staleReasons, ["the mark given was built for another quantity or contract"]);
  assert.equal(shared.positions.find((p) => p.accountId === "A")?.valueUsd, 6);
  assert.equal(shared.reconciled, false);
  assert.match(
    shared.warnings.join(" "),
    /a mark built for another quantity or contract \(B: c1\)/,
  );
  assert.equal(shared.equityUsd, 200 + 6 + 500);
  // keyed by account and contract, each position gets its own mark and the view reconciles
  const own = view(
    new Map([
      [markKey("A", "c1"), markOf(small, 6)],
      [markKey("B", "c1"), markOf(large, 590)],
    ]),
  );
  assert.deepEqual(
    own.positions.map((p) => [p.accountId, p.valueUsd, p.basis]),
    [
      ["A", 6, "current exit value"],
      ["B", 590, "current exit value"],
    ],
  );
  assert.equal(own.reconciled, true);
  // an account given twice would double its cash
  const twice = buildPortfolioView({
    accountType: "live",
    asOf: T,
    balances: [bal("A", 100, 0), bal("A", 100, 0)],
    positions: [],
  });
  assert.equal(twice.ok, false);
  assert.match(twice.reason, /A was given twice/);
  // a negative or unreadable quantity is reported, not dropped in silence; a closed position is neither
  for (const quantity of [-10, Number.NaN]) {
    const v = buildPortfolioView({
      accountType: "live",
      asOf: T,
      balances: [bal("A", 100, 0)],
      positions: [lp("A", quantity), { ...lp("A", 0), contractId: "c0", status: "closed" }],
    });
    if (!v.ok) throw new Error(v.reason);
    assert.equal(v.positions.length, 0);
    assert.equal(v.reconciled, false);
    assert.match(
      v.warnings.join(" "),
      /1 position\(s\) have a negative or unreadable quantity \(A: c1\)/,
    );
  }
});

// ---------------------------------------------------------------- PI-6

void test("PI-6: a correlation that is not a number in −1 to 1 is refused, never simulated", () => {
  const events = ["g1", "g2"].map((id) => event(id, "nfl", [0.5, 0.5]));
  const ps = events.map((e) => pos({ eventId: e.eventId }));
  const broken = (rho: number, ci = { lo: 0, hi: 0 }) => {
    const m = model(0.1);
    return new Map([
      [
        "nfl",
        { ...m, estimates: { ...m.estimates, same_week: { ...m.estimates.same_week, rho, ci } } },
      ],
    ]);
  };
  for (const models of [
    broken(Number.NaN),
    broken(1.7),
    broken(-Infinity),
    broken(0.1, { lo: Number.NaN, hi: 0.2 }),
  ]) {
    assert.throws(() => jointRisk(ps, events, models, { percentile: 0.05 }), RangeError);
    assert.throws(() => dependencyModel(ps, events, models), RangeError);
    assert.throws(() => fallbackRhoOf(models), RangeError);
    const a = allocateInjected(input({ events, existing: ps, models, candidates: [candidate()] }));
    assert.equal(a.status, "refused");
    assert.match(a.reasons[0], /could not be analysed, so nothing is sized/);
    assert.deepEqual(a.allocations, []);
    const c = analyzeChange({
      accountType: "paper",
      capitalUsd: CAPITAL,
      current: ps,
      change: { add: [], reduce: [] },
      events,
      models,
      asOf: AS_OF,
    });
    assert.equal(c.ok, false);
    assert.match(c.reason, /the risk could not be computed/);
  }
  assert.throws(() => fallbackRhoOf(new Map(), Number.NaN), RangeError);
});

// ---------------------------------------------------------------- PI-7

void test("PI-7: where the conservative run applies no adverse assumption, the flags say so", () => {
  const events = ["epl", "liga", "seriea", "mls"].map((l, k) =>
    event(`m${String(k)}`, l, [0.4, 0.3, 0.3]),
  );
  const draws = events.map((e) =>
    pos({ eventId: e.eventId, outcome: "draw", costUsd: 30, teamKey: null }),
  );
  const d = dependencyModel(draws, events);
  assert.ok(d.groups.every((g) => !g.directional));
  const flags = d.uncertainty.flags.join(" ");
  assert.match(
    flags,
    /4 event\(s\) hold positions that do not gain toward one side only \(m0, m1, m2, m3/,
  );
  assert.match(flags, /No adverse assumption is applied to them/);
  assert.match(flags, /not a stressed bound/);
  assert.match(
    jointRisk(draws, events, new Map(), { percentile: 0.05 }).flags.join(" "),
    /No adverse assumption/,
  );
  // positions that gain toward one side are covered by the assumption, and carry no such flag
  const homes = events.map((e) => pos({ eventId: e.eventId, outcome: "home", costUsd: 40 }));
  const h = dependencyModel(homes, events);
  assert.ok(h.groups.every((g) => g.directional));
  assert.doesNotMatch(h.uncertainty.flags.join(" "), /No adverse assumption/);
  // a mixed book names only the events it does not cover
  const mixed = dependencyModel([draws[0], ...homes.slice(1)], events);
  assert.match(
    mixed.uncertainty.flags.join(" "),
    /1 event\(s\) hold positions that do not gain toward one side only \(m0;/,
  );
});

// ---------------------------------------------------------------- PI-8

void test("PI-8: the stake is never less than the cash the costs module says the size costs", () => {
  // a per-contract cost figure rounded down to the cent, beside an exact dollar figure
  const rounded = (n: number): CostResult => {
    const k = costsAt(0.47, 2_000_000)(n);
    return k.available
      ? { ...k, subtractPerContract: Math.floor(k.subtractPerContract * 100) / 100 }
      : k;
  };
  for (const capitalUsd of [10_000, 250_000]) {
    const a = allocateInjected(
      input({
        capitalUsd,
        availableUsd: capitalUsd,
        candidates: [
          candidate({ costs: rounded, capacityContracts: 1e7, expectedReturn: edge(0.62) }),
        ],
      }),
    );
    assert.equal(a.status, "allocated");
    const [x] = a.allocations;
    const k = rounded(x.contracts);
    assert.ok(k.available);
    const cash = x.contracts * k.averagePrice + k.subtractUsd;
    assert.ok(x.stakeUsd >= cash - 1e-9, `${String(x.stakeUsd)} under ${String(cash)}`);
    assert.ok(x.stakeUsd < cash + 0.01 + 1e-9);
    // so the limit that binds is held against the real cash
    assert.equal(x.bindingConstraint, "maximum per position (g1:home:yes:polymarket)");
    assert.ok(cash <= POLICY_LIMITS.maxPctPerPosition * capitalUsd + 1e-9);
  }
});

// ---------------------------------------------------------------- PI-9

void test("PI-9: malformed inputs that would loosen a limit are refused", () => {
  // a negative cost on a held position would add room under every limit it counts in
  const held = (over: Parameters<typeof pos>[0]) =>
    pos({ eventId: "g1", outcome: "home", contractId: "g1:home:yes:polymarket", ...over });
  const refusals: [Parameters<typeof pos>[0], RegExp][] = [
    [{ costUsd: -500 }, /the cost is not a dollar amount of zero or more/],
    [{ costUsd: Number.NaN }, /the cost is not a dollar amount/],
    [{ contracts: -3 }, /number of contracts is not a positive number/],
    [{ contracts: Infinity }, /number of contracts is not a positive number/],
    [{ openedAt: Number.NaN }, /opening time is not a time/],
    [{ teamKey: "" }, /team key is neither a name nor null/],
    [{ payoutBy: { home: Number.NaN } }, /a payout is not a number/],
  ];
  for (const [over, why] of refusals) {
    const a = allocateInjected(input({ existing: [held(over)] }));
    assert.equal(a.status, "refused");
    assert.match(a.reasons[0], why);
    assert.deepEqual(a.allocations, []);
    const c = analyzeChange({
      accountType: "paper",
      capitalUsd: CAPITAL,
      current: [held({ id: "bad", ...over })],
      change: { add: [], reduce: [] },
      events: EVENTS,
      asOf: AS_OF,
    });
    assert.equal(c.ok, false);
  }
  // a venue cap that is not a number was skipped; a missing team skipped the per-team limit
  const a = allocateInjected(
    input({
      candidates: [
        candidate({
          id: "nan-max",
          eventId: "g1",
          capacityContracts: 10,
          venueMaxContracts: Number.NaN,
        }),
        candidate({ id: "nan-limit", eventId: "g2", venuePositionLimit: Number.NaN }),
        candidate({ id: "inf-limit", eventId: "b1", venuePositionLimit: Infinity }),
        candidate({ id: "no-team", eventId: "h1", teamKey: null }),
        candidate({ id: "blank-team", eventId: "h1", teamKey: " " }),
        candidate({ id: "no-team-3way", eventId: "m1", outcome: "away", teamKey: null }),
      ],
    }),
  );
  assert.equal(a.status, "no_action");
  const why = Object.fromEntries(a.leftOut.map((x) => [x.candidateId, x.reason]));
  assert.match(why["nan-max"], /venue maximum size is not a finite number/);
  assert.match(why["nan-limit"], /venue position limit is not a finite number/);
  assert.match(why["inf-limit"], /venue position limit is not a finite number/);
  assert.match(why["no-team"], /names no team on a side that pays on one/);
  assert.match(why["blank-team"], /team key is neither a name nor null/);
  assert.match(why["no-team-3way"], /names no team on a side that pays on one/);
  // a draw pays on no team: it is still sized
  const draw = allocateInjected(
    input({
      candidates: [
        candidate({
          eventId: "m1",
          outcome: "draw",
          teamKey: null,
          costs: costsAt(0.27),
          expectedReturn: edge(0.35),
        }),
      ],
    }),
  );
  assert.equal(draw.status, "allocated");
  for (const over of [{ asOf: Number.NaN }, { maxLockupDays: -1 }, { maxLockupDays: Number.NaN }])
    assert.equal(allocateInjected(input(over)).status, "refused", JSON.stringify(over));
  const kelly = allocateInjected(
    input({ settings: settingsFor(POLICY_LIMITS, { kellyFraction: Number.NaN }) }),
  );
  assert.equal(kelly.status, "refused");
  assert.match(kelly.reasons[0], /Kelly fraction is not a number/);
});

// ---------------------------------------------------------------- PI-10

void test("PI-10: an event named twice is refused everywhere", async () => {
  for (const events of [
    [event("g1", "nfl", [0.6, 0.4]), event("g1", "nfl", null)],
    [event("g1", "nfl", null), event("g1", "nfl", [0.6, 0.4])],
  ]) {
    const a = allocateInjected(input({ events }));
    assert.equal(a.status, "refused");
    assert.match(a.reasons[0], /the event list names g1 more than once/);
    assert.deepEqual(a.allocations, []);
    const viaRequest = await allocateFrom(request({ events }), contextFor(eligibilityDoc()), SIMS);
    assert.equal(viaRequest.status, "refused");
    assert.throws(() => eventGroups([pos()], events), /names g1 more than once/);
    assert.throws(() => dependencyModel([pos()], events), /names g1 more than once/);
    const c = analyzeChange({
      accountType: "paper",
      capitalUsd: CAPITAL,
      current: [pos()],
      change: { add: [], reduce: [] },
      events,
      asOf: AS_OF,
    });
    assert.equal(c.ok, false);
    assert.match(c.reason, /names g1 more than once/);
  }
});

// ---------------------------------------------------------------- PI-11

void test("PI-11: prototype-named outcomes, capitalised draws and duplicate additions", () => {
  // an outcome called `constructor` with an empty payout table read Object.prototype.constructor
  const e = event("x", "nfl", [0.5, 0.5], { outcomes: ["constructor", "toString"] });
  for (const outcome of ["constructor", "toString"]) {
    const [g] = eventGroups([pos({ eventId: "x", outcome, costUsd: 40, payoutBy: {} })], [e]);
    assert.deepEqual(
      g.byOutcome.map((x) => x.pnlUsd).sort((a, b) => a - b),
      [-40, 60],
    );
    assert.equal(g.priced, true);
  }
  // the draws stress finds a draw however the venue spells it
  for (const name of ["Draw", "DRAW", "Tie", " draw "]) {
    const m = event("m9", "epl", [0.45, 0.27, 0.28], { outcomes: ["Home", name, "Away"] });
    const c = analyzeChange({
      accountType: "paper",
      capitalUsd: CAPITAL,
      current: [pos({ id: "d", eventId: "m9", outcome: name, costUsd: 30, teamKey: null })],
      change: { add: [], reduce: [] },
      events: [m],
      asOf: AS_OF,
    });
    assert.ok(c.ok);
    // every drawable event is drawn: the position pays 100 − 30, not its expected −3
    assert.equal(c.current.stress.find((s) => s.scenario === "draws")?.pnlUsd, 70);
  }
  // the same addition twice
  const add = pos({ id: "n", eventId: "g2", costUsd: 100 });
  const twice = applyChange([pos({ id: "h" })], { add: [add, add], reduce: [] });
  assert.deepEqual(twice.problems, ["n is added more than once"]);
  const c = analyzeChange({
    accountType: "paper",
    capitalUsd: CAPITAL,
    current: [pos({ id: "h" })],
    change: { add: [add, { ...add }], reduce: [] },
    events: EVENTS,
    asOf: AS_OF,
  });
  assert.equal(c.ok, false);
  assert.match(c.reason, /n is added more than once/);
});

// ---------------------------------------------------------------- PI-12

void test("PI-12: a stake scaled back to the weekly budget passes the value and Kelly tests again", () => {
  // a made-up cost that makes sizes from 5 to 60 contracts lose money and leaves the others alone
  const banded = withOther(0.6, (n) => (n >= 5 && n <= 60 ? 0.1 * n : 0));
  const c = candidate({ minContracts: 2, costs: banded });
  const free = allocateInjected(input({ candidates: [c] }));
  assert.equal(free.status, "allocated");
  assert.ok(free.allocations[0].contracts > 60);
  // a budget of ten dollars scales the stake into the losing band
  const limits = { ...POLICY_LIMITS, weeklyRiskBudgetPct: 0.001 };
  const a = allocateInjected(input({ candidates: [c], limits, settings: settingsFor(limits) }));
  for (const x of a.allocations) {
    assert.ok(x.expectedNetUsd.conservative > 0, `${String(x.contracts)} contracts lose money`);
    assert.ok(x.contracts < 5 || x.contracts > 60);
  }
  assert.equal(a.status, "no_action");
  assert.match(a.reasons[0], /leaves no room under the weekly risk budget/);
  assert.equal(
    a.leftOut[0].reason,
    "scaled out to keep the conservative bad-week loss within the weekly risk budget",
  );
});

// ---------------------------------------------------------------- PI-13

void test("PI-13: order is by code unit, the same on every machine", () => {
  // localeCompare puts "_x" and "a" before "B"; code-unit order puts "B" first
  const ids = ["a", "B", "_x", "Z1", "z-1", "z_1"];
  const a = allocateInjected(
    input({
      eligibility: [],
      candidates: ids.map((id, k) => candidate({ id, eventId: EVENTS[k % EVENTS.length].eventId })),
    }),
  );
  assert.deepEqual(
    a.leftOut.map((x) => x.candidateId),
    ["B", "Z1", "_x", "a", "z-1", "z_1"],
  );
  const events = ids.map((id) => event(id, "nfl", [0.5, 0.5]));
  const ps = events.map((e) => pos({ eventId: e.eventId, costUsd: 50 }));
  assert.deepEqual(
    eventGroups(ps, events).map((g) => g.eventId),
    ["B", "Z1", "_x", "a", "z-1", "z_1"],
  );
  assert.deepEqual(dependencyModel(ps, events).uncertainty.unpricedEvents, []);
  const here = fileURLToPath(new URL(".", import.meta.url));
  // no locale-dependent comparison is left (a bare sort() of strings is already code-unit order)
  const localeSorted = readdirSync(here)
    .filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts"))
    .filter((f) => readFileSync(`${here}${f}`, "utf8").includes(".localeCompare("));
  assert.deepEqual(localeSorted, []);
});

// ---------------------------------------------------------------- PI-14

void test("PI-14: fees are the venue's fees; other costs on top of the fill are reported apart", () => {
  const a = allocateInjected(
    input({ candidates: [candidate({ costs: withOther(0.6, (n) => 0.004 * n) })] }),
  );
  assert.equal(a.status, "allocated");
  const [x] = a.allocations;
  const plain = costsAt(0.6)(x.contracts);
  assert.ok(plain.available);
  const r = (v: number) => Math.round(v * 100) / 100;
  assert.equal(x.feesUsd, r(plain.subtractUsd));
  assert.equal(x.otherCostsUsd, r(0.004 * x.contracts));
  assert.ok(x.otherCostsUsd > 0);
  assert.equal(a.totals.feesUsd, x.feesUsd);
  assert.equal(a.totals.otherCostsUsd, x.otherCostsUsd);
  // both are inside the stake
  assert.ok(
    x.stakeUsd >= x.contracts * plain.averagePrice + plain.subtractUsd + 0.004 * x.contracts - 1e-9,
  );
});
