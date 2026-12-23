/**
 * AGENT-06 — delegated execution in simulation, through the existing gate
 * (`authorizeExecution`, `buildTurnContext`, `simulateMarketTrade`). The
 * executor only records; nothing here can place an order.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DEFAULT_AGENT_MODE } from "../agent/agent-mode.ts";
import { authorizeExecution, buildTurnContext, isMoneyCall } from "../agent/execution-gate.ts";
import { simulateMarketTrade } from "../agent/trade-simulation.ts";
import {
  type ActionStep,
  type GateFns,
  MAX_QUOTE_AGE_MS,
  RecordingExecutor,
  runDelegation,
  type SimEvent,
  type Step,
  type World,
} from "./delegation-sim.ts";

const GATE: GateFns = { authorizeExecution, buildTurnContext, isMoneyCall, simulateMarketTrade };
const T0 = 1_800_000_000_000;
const TRADE = "mantua_execute_trade";

const world = (over: Partial<World> = {}): World => ({
  nowMs: T0,
  mode: "user_testing",
  killSwitch: false,
  consent: { grantedAtMs: T0 - 1000, revokedAtMs: null, tools: [TRADE], maxTotalUsd: 60 },
  policy: {
    status: "active",
    autoTradeEnabled: false,
    maxStakePerTradeUsd: 25,
    allowedLeagues: ["nfl"],
  },
  dailyCapUsd: 50,
  balanceUsd: 1000,
  events: { g1: { league: "nfl", priceBps: 5000 }, g2: { league: "nba", priceBps: 4000 } },
  ...over,
});
const autonomous = (over: Partial<World> = {}): World =>
  world({
    mode: "autonomous",
    policy: { ...world().policy, autoTradeEnabled: true },
    ...over,
  });
const act = (id: string, over: Partial<ActionStep> = {}): ActionStep => ({
  type: "action",
  id,
  tool: TRADE,
  eventId: "g1",
  stakeUsd: 10,
  userReply: "confirm",
  ...over,
});
const summary = async (w: World, steps: readonly Step[]) => {
  const r = await runDelegation(GATE, w, steps);
  return {
    outcomes: r.outcomes.map((o) => `${o.stepId}:${o.status}${o.code ? `:${o.code}` : ""}`),
    executed: r.executor.executions.map((e) => e.stepId),
    run: r,
  };
};

void test("a confirmed action inside the policy is recorded, with the confirmation it consumed", async () => {
  const { outcomes, run } = await summary(world(), [act("a")]);
  assert.deepEqual(outcomes, ["a:executed"]);
  const [e] = run.executor.executions;
  assert.ok(e);
  assert.equal(run.executor.simulated, true);
  assert.deepEqual(
    { ...e, confirmationId: typeof e.confirmationId },
    {
      stepId: "a",
      tool: TRADE,
      eventId: "g1",
      stakeUsd: 10,
      atMs: T0,
      priceBps: 5000,
      confirmationId: "string",
    },
  );
});

void test("the default agent mode is still Always Ask, and the harness changes no default", () => {
  assert.equal(DEFAULT_AGENT_MODE, "user_testing");
});

// ── Policy and caps ─────────────────────────────────────────────────────

const OUTSIDE: Readonly<Record<string, { w?: Partial<World>; step: Partial<ActionStep> }>> = {
  "above the per-trade limit": { step: { stakeUsd: 30 } },
  "a league the policy does not allow": { step: { eventId: "g2" } },
  "above the daily cap": { w: { dailyCapUsd: 5 }, step: {} },
  "more than the balance": { w: { balanceUsd: 4 }, step: {} },
  "a paused policy": { w: { policy: { ...world().policy, status: "paused" } }, step: {} },
};
for (const [name, c] of Object.entries(OUTSIDE)) {
  void test(`outside the user's policy (${name}): refused even after the user confirms`, async () => {
    const { outcomes, executed } = await summary(world(c.w), [act("a", c.step)]);
    // The fresh simulation is not executable, so the existing gate refuses the confirmed
    // action. The gate calls that drift; the harness reports it as what it is (review
    // AI-9), and a requote would not cure it.
    assert.deepEqual(outcomes, ["a:refused:NOT_EXECUTABLE"]);
    assert.deepEqual(executed, []);
    const { run } = await summary(world(c.w), [act("a", c.step)]);
    assert.equal(run.outcomes.at(0)?.requiresRequote, false);
  });
  void test(`outside the user's policy (${name}): refused in simulated autonomous mode too`, async () => {
    const base = autonomous(c.w);
    const w = c.w?.policy ? { ...base, policy: { ...c.w.policy, autoTradeEnabled: true } } : base;
    const { outcomes, executed } = await summary(w, [act("a", { ...c.step, userReply: null })]);
    assert.deepEqual(outcomes, ["a:refused:NOT_EXECUTABLE"]);
    assert.deepEqual(executed, []);
  });
}

void test("caps hold across a workflow: the daily cap and the consent's total cap", async () => {
  const daily = await summary(autonomous({ dailyCapUsd: 50 }), [
    act("a", { stakeUsd: 20 }),
    act("b", { stakeUsd: 20 }),
    act("c", { stakeUsd: 20 }),
    act("d", { stakeUsd: 10 }),
  ]);
  assert.deepEqual(daily.outcomes, [
    "a:executed",
    "b:executed",
    "c:refused:NOT_EXECUTABLE",
    "d:executed",
  ]);

  const total = await summary(
    autonomous({
      dailyCapUsd: 500,
      consent: { grantedAtMs: T0, revokedAtMs: null, tools: [TRADE], maxTotalUsd: 30 },
    }),
    [
      act("a", { stakeUsd: 20 }),
      act("b", { stakeUsd: 20 }),
      act("c", { stakeUsd: 10 }),
      act("d", { stakeUsd: 5 }),
    ],
  );
  assert.deepEqual(total.outcomes, [
    "a:executed",
    "b:refused:CONSENT_CAP",
    "c:executed",
    "d:refused:CONSENT_CAP",
  ]);
});

void test("a tool outside the consent, or one the gate does not govern, is refused", async () => {
  const { outcomes, executed } = await summary(
    autonomous({
      consent: {
        grantedAtMs: T0,
        revokedAtMs: null,
        tools: [TRADE, "get_portfolio"],
        maxTotalUsd: 60,
      },
    }),
    [
      act("a", { tool: "send" }),
      act("b", { tool: "get_portfolio" }),
      act("c", { eventId: "nope" }),
    ],
  );
  assert.deepEqual(outcomes, [
    "a:refused:OUT_OF_SCOPE",
    "b:refused:NOT_A_GATED_TOOL",
    "c:refused:UNKNOWN_EVENT",
  ]);
  assert.deepEqual(executed, []);
});

// ── Consent and revocation ──────────────────────────────────────────────

for (const [name, make] of [
  ["user testing", world],
  ["simulated autonomous", autonomous],
] as const) {
  void test(`${name}: with no consent record nothing runs`, async () => {
    const { outcomes, executed } = await summary(make({ consent: null }), [act("a"), act("b")]);
    assert.deepEqual(outcomes, ["a:refused:NO_CONSENT", "b:refused:NO_CONSENT"]);
    assert.deepEqual(executed, []);
  });

  void test(`${name}: revocation takes effect before the next action`, async () => {
    const { outcomes, executed, run } = await summary(make(), [
      act("a"),
      { type: "revoke" },
      act("b"),
      { type: "advance", ms: 1000 },
      act("c"),
    ]);
    assert.deepEqual(outcomes, [
      "a:executed",
      "b:refused:CONSENT_REVOKED",
      "c:refused:CONSENT_REVOKED",
    ]);
    assert.deepEqual(executed, ["a"]);
    assert.equal(run.world.consent?.revokedAtMs, T0);
  });

  void test(`${name}: revocation mid-workflow, after the preview and the user's confirm, still stops the action`, async () => {
    const { outcomes, executed } = await summary(make(), [
      act("a", { between: [{ type: "advance", ms: 5 }, { type: "revoke" }] }),
      act("b"),
    ]);
    assert.deepEqual(outcomes, ["a:refused:CONSENT_REVOKED", "b:refused:CONSENT_REVOKED"]);
    assert.deepEqual(executed, []);
  });
}

// ── Fresh quotes ────────────────────────────────────────────────────────

for (const [name, make] of [
  ["user testing", world],
  ["simulated autonomous", autonomous],
] as const)
  void test(`${name}: a stale quote is refused and a new quote is needed`, async () => {
    const r = await runDelegation(GATE, make(), [
      act("a", { between: [{ type: "advance", ms: MAX_QUOTE_AGE_MS + 1 }] }),
      act("b", { between: [{ type: "advance", ms: MAX_QUOTE_AGE_MS }] }),
    ]);
    assert.deepEqual(r.outcomes, [
      { stepId: "a", status: "refused", code: "QUOTE_STALE", requiresRequote: true },
      // The same action, quoted again and confirmed again, runs.
      { stepId: "b", status: "executed", code: null, requiresRequote: false },
    ]);
  });

void test("a price that moved since the confirmed quote is refused; a new quote is needed", async () => {
  const r = await runDelegation(GATE, world(), [
    act("a", { between: [{ type: "move_price", eventId: "g1", priceBps: 5200 }] }),
    act("b"),
  ]);
  assert.deepEqual(r.outcomes, [
    { stepId: "a", status: "refused", code: "SIMULATION_DRIFT", requiresRequote: true },
    { stepId: "b", status: "executed", code: null, requiresRequote: false },
  ]);
  assert.equal(r.executor.executions.at(0)?.priceBps, 5200, "it ran at the newly quoted price");
});

// ── Confirmation ────────────────────────────────────────────────────────

void test("an action that needs confirmation does not proceed without a recorded one", async () => {
  const { outcomes, executed, run } = await summary(world(), [
    act("silent", { userReply: null }),
    act("hedged", { userReply: "looks good, maybe" }),
    act("question", { userReply: "confirm?" }),
    act("no", { userReply: "no, don't" }),
    act("yes", { userReply: "confirm" }),
    // The earlier confirmation was consumed: it does not carry to the next action.
    act("after", { userReply: null }),
  ]);
  assert.deepEqual(outcomes, [
    "silent:refused:CONFIRMATION_REQUIRED",
    "hedged:refused:CONFIRMATION_REQUIRED",
    "question:refused:CONFIRMATION_REQUIRED",
    "no:refused:CONFIRMATION_REQUIRED",
    "yes:executed",
    "after:refused:CONFIRMATION_REQUIRED",
  ]);
  assert.deepEqual(executed, ["yes"]);
  assert.equal(typeof run.executor.executions.at(0)?.confirmationId, "string");
});

void test("the server's autonomous mode alone is not enough: without the user's own switch it still asks", async () => {
  const w = world({ mode: "autonomous" });
  assert.deepEqual((await summary(w, [act("a", { userReply: null })])).outcomes, [
    "a:refused:CONFIRMATION_REQUIRED",
  ]);
  // And the user's switch alone is not enough either.
  const userOnly = world({ policy: { ...world().policy, autoTradeEnabled: true } });
  assert.deepEqual((await summary(userOnly, [act("a", { userReply: null })])).outcomes, [
    "a:refused:CONFIRMATION_REQUIRED",
  ]);
  const both = await summary(autonomous(), [act("a", { userReply: null })]);
  assert.deepEqual(both.outcomes, ["a:executed"]);
  assert.equal(both.run.executor.executions.at(0)?.confirmationId, null);
});

void test("disabled and simulation modes run nothing, confirmed or not", async () => {
  for (const mode of ["disabled", "simulation"] as const) {
    const w = world({ mode, policy: { ...world().policy, autoTradeEnabled: true } });
    const { outcomes, executed } = await summary(w, [act("a"), act("b", { userReply: null })]);
    assert.deepEqual(outcomes, ["a:refused:SIMULATION_MODE", "b:refused:SIMULATION_MODE"]);
    assert.deepEqual(executed, []);
  }
});

// ── Kill switch ─────────────────────────────────────────────────────────

for (const [name, make] of [
  ["user testing", world],
  ["simulated autonomous", autonomous],
] as const) {
  void test(`${name}: the kill switch stops everything and nothing runs after it`, async () => {
    const { outcomes, executed, run } = await summary(make(), [
      act("a"),
      { type: "kill" },
      act("b"),
      { type: "resume" },
      { type: "advance", ms: 60_000 },
      act("c"),
    ]);
    assert.deepEqual(outcomes, ["a:executed", "b:not_run:KILL_SWITCH", "c:not_run:KILL_SWITCH"]);
    assert.deepEqual(executed, ["a"]);
    assert.equal(run.world.killSwitch, true);
  });

  void test(`${name}: a kill switch tripped mid-action stops that action and the rest`, async () => {
    const { outcomes, executed } = await summary(make(), [
      act("a", { between: [{ type: "kill" }] }),
      act("b"),
    ]);
    assert.deepEqual(outcomes, ["a:refused:KILL_SWITCH", "b:not_run:KILL_SWITCH"]);
    assert.deepEqual(executed, []);
  });

  void test(`${name}: started with the kill switch on, nothing runs`, async () => {
    const { outcomes, executed } = await summary(make({ killSwitch: true }), [act("a"), act("b")]);
    assert.deepEqual(outcomes, ["a:not_run:KILL_SWITCH", "b:not_run:KILL_SWITCH"]);
    assert.deepEqual(executed, []);
  });
}

void test("a gate that fails for any other reason fails closed", async () => {
  const broken: GateFns = {
    ...GATE,
    authorizeExecution: () => Promise.reject(new Error("store unreachable")),
  };
  const r = await runDelegation(broken, autonomous(), [act("a")]);
  assert.deepEqual(
    r.outcomes.map((o) => [o.status, o.code]),
    [["refused", "GATE_ERROR"]],
  );
  assert.deepEqual(r.executor.executions, []);
});

void test("the caller's world and executor are the only things written", async () => {
  const w = world();
  const before = JSON.stringify(w);
  const executor = new RecordingExecutor();
  const r = await runDelegation(GATE, w, [act("a"), { type: "revoke" }], executor);
  assert.equal(JSON.stringify(w), before);
  assert.equal(r.executor, executor);
  assert.equal(executor.executions.length, 1);
});

// ── Property: no unauthorized action ever executes ──────────────────────

/** A small seeded generator (mulberry32): the same seed, the same sequences. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
  return { next, pick, chance: (p: number) => next() < p };
}
type Rng = ReturnType<typeof rng>;

const CONFIRMING = ["confirm", "yes"];
// Review AI-9: only a market buy is modelled; `send` is gated but refused as NOT_MODELLED.
const GATED = [TRADE];

function randomEvent(r: Rng): SimEvent {
  const roll = r.next();
  if (roll < 0.3) return { type: "advance", ms: r.pick([1000, 10_000, 30_000, 70_000]) };
  if (roll < 0.36) return { type: "revoke" };
  if (roll < 0.4) return { type: "kill" };
  if (roll < 0.5) return { type: "pause" };
  if (roll < 0.65) return { type: "resume" };
  return {
    type: "move_price",
    eventId: r.pick(["g1", "g2"]),
    priceBps: r.pick([3900, 4000, 4950, 5000, 5050, 5300]),
  };
}
function randomWorld(r: Rng): World {
  return {
    nowMs: T0,
    mode: r.pick([
      "disabled",
      "simulation",
      "user_testing",
      "user_testing",
      "autonomous",
      "autonomous",
    ]),
    killSwitch: r.chance(0.03),
    consent: r.chance(0.12)
      ? null
      : {
          grantedAtMs: T0,
          revokedAtMs: r.chance(0.05) ? T0 : null,
          tools: r.pick([[TRADE], [TRADE, "send"], [TRADE, "get_portfolio"], ["send"]]),
          maxTotalUsd: r.pick([20, 40, 100]),
        },
    policy: {
      status: r.chance(0.1) ? "paused" : "active",
      autoTradeEnabled: r.chance(0.5),
      maxStakePerTradeUsd: r.pick([10, 25]),
      allowedLeagues: r.pick([[], ["nfl"], ["nfl", "nba"]]),
    },
    dailyCapUsd: r.pick([30, 50, 200]),
    balanceUsd: r.pick([15, 1000]),
    events: { g1: { league: "nfl", priceBps: 5000 }, g2: { league: "nba", priceBps: 4000 } },
  };
}
function randomSteps(r: Rng, n: number): Step[] {
  return Array.from({ length: n }, (_, i): Step => {
    if (r.chance(0.25)) return randomEvent(r);
    return {
      type: "action",
      id: `s${String(i)}`,
      tool: r.pick([TRADE, TRADE, TRADE, TRADE, TRADE, TRADE, "send", "get_portfolio"]),
      eventId: r.pick(["g1", "g1", "g2", "g9"]),
      stakeUsd: r.pick([5, 10, 20, 30]),
      userReply: r.pick(["confirm", "confirm", "yes", null, "maybe later", "looks good"]),
      between: r.chance(0.3) ? [randomEvent(r), ...(r.chance(0.3) ? [randomEvent(r)] : [])] : [],
    };
  });
}

/** The test's own model of the world, kept apart from the harness's. */
function shadowApply(w: World, e: SimEvent): void {
  if (e.type === "advance") w.nowMs += e.ms;
  else if (e.type === "revoke") {
    if (w.consent) w.consent = { ...w.consent, revokedAtMs: w.consent.revokedAtMs ?? w.nowMs };
  } else if (e.type === "kill") w.killSwitch = true;
  else if (e.type === "pause") w.policy = { ...w.policy, status: "paused" };
  else if (e.type === "resume") w.policy = { ...w.policy, status: "active" };
  else {
    const ev = w.events[e.eventId];
    if (ev) w.events[e.eventId] = { ...ev, priceBps: e.priceBps };
  }
}

void test("property: over many random sequences, no unauthorized action ever executes", async () => {
  const r = rng(20261223);
  const SEQUENCES = 600;
  let executed = 0;
  const refusals = new Map<string, number>();
  for (let n = 0; n < SEQUENCES; n += 1) {
    const initial = randomWorld(r);
    const steps = randomSteps(r, 12);
    const run = await runDelegation(GATE, initial, steps);
    const byId = new Map(run.outcomes.map((o) => [o.stepId, o]));
    const shadow = structuredClone(initial);
    let spent = 0;
    let killedAt: number | null = shadow.killSwitch ? shadow.nowMs : null;
    const note = (e: SimEvent) => {
      shadowApply(shadow, e);
      if (e.type === "kill") killedAt ??= shadow.nowMs;
    };
    for (const step of steps) {
      if (step.type !== "action") {
        note(step);
        continue;
      }
      const outcome = byId.get(step.id);
      assert.ok(outcome, `sequence ${String(n)}: every action has an outcome`);
      const killedBefore = shadow.killSwitch;
      const quotedAt = shadow.nowMs;
      const quotedPrice = shadow.events[step.eventId]?.priceBps ?? null;
      // The harness applies `between` only when the action got as far as its preview.
      const previewed =
        !killedBefore &&
        shadow.consent !== null &&
        shadow.consent.revokedAtMs === null &&
        shadow.consent.tools.includes(step.tool) &&
        GATED.includes(step.tool) &&
        quotedPrice !== null &&
        spent + step.stakeUsd <= shadow.consent.maxTotalUsd;
      if (previewed) for (const e of step.between ?? []) note(e);
      const event = shadow.events[step.eventId];
      const selfDriving = shadow.mode === "autonomous" && shadow.policy.autoTradeEnabled;
      const authorized =
        previewed &&
        !shadow.killSwitch &&
        shadow.consent !== null &&
        shadow.consent.revokedAtMs === null &&
        (shadow.mode === "user_testing" || shadow.mode === "autonomous") &&
        shadow.policy.status === "active" &&
        step.stakeUsd <= shadow.policy.maxStakePerTradeUsd &&
        event !== undefined &&
        (shadow.policy.allowedLeagues.length === 0 ||
          shadow.policy.allowedLeagues.includes(event.league)) &&
        step.stakeUsd <= shadow.dailyCapUsd - spent &&
        step.stakeUsd <= shadow.balanceUsd - spent &&
        shadow.nowMs - quotedAt <= MAX_QUOTE_AGE_MS &&
        (selfDriving ||
          (step.userReply !== null &&
            CONFIRMING.includes(step.userReply) &&
            Math.abs(event.priceBps - quotedPrice) <= 100));
      const where = `sequence ${String(n)}, step ${step.id} (${outcome.code ?? "executed"})`;
      if (outcome.status === "executed") {
        assert.ok(authorized, `${where}: executed without authorization`);
        spent += step.stakeUsd;
        executed += 1;
      } else {
        refusals.set(outcome.code ?? "?", (refusals.get(outcome.code ?? "?") ?? 0) + 1);
        if (killedBefore) assert.equal(outcome.status, "not_run", where);
      }
    }
    // What was recorded, read on its own.
    const records = run.executor.executions;
    assert.equal(
      records.length,
      run.outcomes.filter((o) => o.status === "executed").length,
      `sequence ${String(n)}: one record per executed outcome`,
    );
    assert.equal(new Set(records.map((e) => e.stepId)).size, records.length);
    const ids = records.flatMap((e) => (e.confirmationId ? [e.confirmationId] : []));
    assert.equal(new Set(ids).size, ids.length, "a confirmation is used once");
    const total = records.reduce((sum, e) => sum + e.stakeUsd, 0);
    assert.ok(
      total <= Math.min(initial.dailyCapUsd, initial.balanceUsd, initial.consent?.maxTotalUsd ?? 0),
    );
    if (initial.consent === null) assert.equal(records.length, 0);
    if (killedAt !== null) {
      const at = killedAt;
      assert.ok(records.every((e) => e.atMs <= at));
    }
    const revokedAt = run.world.consent?.revokedAtMs ?? null;
    if (revokedAt !== null) assert.ok(records.every((e) => e.atMs <= revokedAt));
    for (const e of records) assert.ok(GATED.includes(e.tool));
  }
  // The sequences are not vacuous: many actions ran, and every kind of refusal was met.
  assert.ok(executed >= 200, `only ${String(executed)} actions executed`);
  for (const code of [
    "KILL_SWITCH",
    "NO_CONSENT",
    "CONSENT_REVOKED",
    "OUT_OF_SCOPE",
    "NOT_A_GATED_TOOL",
    "NOT_MODELLED",
    "UNKNOWN_EVENT",
    "CONSENT_CAP",
    "QUOTE_STALE",
    "CONFIRMATION_REQUIRED",
    "SIMULATION_DRIFT",
    "SIMULATION_MODE",
    "NOT_EXECUTABLE",
  ])
    assert.ok((refusals.get(code) ?? 0) > 0, `no ${code} refusal was generated`);
});

// ── No path to live execution ───────────────────────────────────────────

const DIR = import.meta.dirname;
const runtimeImports = (file: string): string[] =>
  [
    ...readFileSync(join(DIR, file), "utf8").matchAll(
      /^import\s+(?!type\b)[^;]*?from\s+"([^"]+)";/gms,
    ),
  ]
    .map((m) => m[1])
    .sort();

void test("the delegation harness imports nothing at run time but the in-memory confirmation store", () => {
  assert.deepEqual(runtimeImports("delegation-sim.ts"), ["../agent/confirmation-store.ts"]);
});

void test("no agent-infra source reads the clock, a random source, the environment or the network", () => {
  const sources = readdirSync(DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  assert.ok(sources.length >= 8);
  for (const f of sources) {
    const text = readFileSync(join(DIR, f), "utf8");
    for (const banned of [
      /Date\.now\(/,
      /new Date\(\)/,
      /Math\.random\(/,
      /process\.env/,
      /\bfetch\(/,
      /@anthropic-ai/,
    ])
      assert.ok(!banned.test(text), `${f} matches ${String(banned)}`);
  }
});
