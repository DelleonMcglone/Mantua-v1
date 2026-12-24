/**
 * Regression tests for pull request A6 of the capability activation plan
 * (section 6): the event rules of the order log (EX-R), limits from the risk
 * policy, and the router's contract and exposure checks.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { drawSpec, terms } from "../market-intel/fixtures-fake.ts";
import type { ContractTerms } from "../market-intel/terms.ts";
import { limitsAt, readPolicy } from "../risk/policy.ts";
import type { ExecLimits } from "./executor.ts";
import { exposureAnswer } from "./order-gate.ts";
import { copyEvent, fold, memoryLog, type ExecEvent } from "./order-log.ts";
import { gatherVenueInputs } from "./plan.ts";
import { capsOf, committedPolicy, policyLimitsAt } from "./policy-limits.ts";
import type { RouteDecision, RouteRequest, RouterVenueInput } from "./router.ts";
import { seededRng } from "./rng.ts";
import {
  account,
  ASKED,
  assertMatchesVenue,
  C,
  EQUIVALENT,
  executor,
  GAME,
  held,
  intent,
  LIMITS,
  lv,
  manualClock,
  routeNow as route,
  sportsFees,
  T0,
  USD,
  venue,
} from "./test-kit.ts";
import type { VenueFill } from "./types.ts";
import { worstBuyMicro } from "./units.ts";

/** A value of the wrong type, passed as a caller without type checking would pass it. */
const wrong = (x: unknown): never => x as never;

// ── EX-R: the event log ──────────────────────────────────────────────────

const FILL: VenueFill = {
  fillId: "f1",
  venueOrderId: "v1",
  clientOrderId: "A",
  contractId: C,
  side: "buy",
  qty: 5n,
  priceMicro: 420_000n,
  feeMicro: 60_000n,
  liquidity: "taker",
  at: T0,
};
/** One valid event of every kind; the type demands all of them. */
const VALID: { readonly [K in ExecEvent["type"]]: Extract<ExecEvent, { readonly type: K }> } = {
  baseline: {
    type: "baseline",
    venueId: "sim-a",
    cashMicro: 5n,
    positions: { [C]: 3n },
    cursor: 0,
    at: T0,
  },
  intent: { type: "intent", key: "A", intent: intent("A"), at: T0 },
  blocked: { type: "blocked", key: "", reason: "invalid_order", at: T0 },
  attempt: { type: "attempt", key: "A", attempt: 1, windowMs: 1_000, at: T0 },
  not_sent: { type: "not_sent", key: "A", at: T0 },
  timed_out: { type: "timed_out", key: "A", at: T0 },
  absent: { type: "absent", key: "A", at: T0 },
  abandoned: { type: "abandoned", key: "A", reason: "expired", at: T0 },
  acked: { type: "acked", key: "A", venueOrderId: "v1", at: T0 },
  venue_state: {
    type: "venue_state",
    key: "A",
    status: "open",
    venueFilledQty: 0n,
    rejectReason: null,
    confirmed: true,
    at: T0,
  },
  cancel_requested: { type: "cancel_requested", key: "A", at: T0 },
  fill: { type: "fill", venueId: "sim-a", key: "A", fill: FILL, at: T0 },
  cursor: { type: "cursor", venueId: "sim-a", seq: 4, at: T0 },
  written_off: {
    type: "written_off",
    key: "A",
    reason: "lost",
    operator: "ops",
    unreadQty: 3n,
    at: T0,
  },
  stop: { type: "stop", reason: "test", at: T0 },
};
const KINDS = Object.values(VALID);
/** No field of any kind, or of a fill or an intent, accepts one of these. */
const NEVER_VALID: readonly unknown[] = [
  undefined,
  { valueOf: () => 1 },
  ["x"],
  () => 1,
  Symbol("x"),
  Number.NaN,
  Number.POSITIVE_INFINITY,
  -1,
  -1n,
];
/** Every place the log refuses an event: the store, seeded and appended, and the fold. */
const refusedEverywhere = async (e: unknown, what: string): Promise<void> => {
  assert.throws(() => memoryLog([wrong(e)]), /the log is refused/, `seeded: ${what}`);
  await assert.rejects(
    memoryLog().append(wrong(e), 0, {}),
    /the log is refused/,
    `appended: ${what}`,
  );
  assert.throws(() => fold([wrong(e)]), /the log is refused/, `folded: ${what}`);
};

void test("EX-R: every kind of event is accepted as written, frozen, and shares no object with its source", () => {
  for (const e of KINDS) {
    const c = copyEvent(e);
    assert.deepEqual(c, e);
    assert.ok(Object.isFrozen(c));
    for (const [k, v] of Object.entries(c))
      if (typeof v === "object" && v !== null) {
        assert.ok(Object.isFrozen(v), `${e.type}.${k}`);
        assert.notEqual(v, (e as unknown as Record<string, unknown>)[k], `${e.type}.${k}`);
      }
  }
});

void test("EX-R: every field of every kind is refused when malformed or missing, and so is an extra field or an unknown kind", async () => {
  for (const e of KINDS) {
    for (const field of Object.keys(e)) {
      for (const [n, bad] of NEVER_VALID.entries())
        await refusedEverywhere({ ...e, [field]: bad }, `${e.type}.${field} value ${String(n)}`);
      const { [field]: _gone, ...rest } = e as unknown as Record<string, unknown>;
      await refusedEverywhere(rest, `${e.type} without ${field}`);
    }
    await refusedEverywhere({ ...e, extra: 1 }, `${e.type} with an extra field`);
    await refusedEverywhere({ ...e, [Symbol("s")]: 1 }, `${e.type} with a symbol field`);
  }
  for (const type of ["resume", "constructor", "__proto__", "", 1, null])
    await refusedEverywhere({ type, key: "A", at: T0 }, String(type));
  for (const e of [null, undefined, 1, "stop", []]) refusedEverywhere(e, String(e));
});

void test("EX-R: a fill and an intent inside an event are held to the same rules, and so are ranges", async () => {
  for (const field of Object.keys(FILL)) {
    for (const [n, bad] of NEVER_VALID.entries())
      await refusedEverywhere(
        { ...VALID.fill, fill: { ...FILL, [field]: bad } },
        `fill.${field} value ${String(n)}`,
      );
  }
  const fills: Partial<Record<keyof VenueFill, unknown>>[] = [
    { qty: 0n },
    { qty: 5 },
    { priceMicro: 0n },
    { priceMicro: 1_000_000n },
    { side: "hold" },
    { liquidity: "both" },
    { fillId: "" },
  ];
  for (const f of fills)
    await refusedEverywhere({ ...VALID.fill, fill: { ...FILL, ...f } }, Object.keys(f).join());
  await refusedEverywhere(
    { ...VALID.fill, fill: { ...FILL, extra: 1 } },
    "a fill with an extra field",
  );
  const intents: Record<string, unknown>[] = [
    { qty: 0n },
    { qty: -5n },
    { qty: 2_000_000_000n },
    { limitPriceMicro: 0n },
    { limitPriceMicro: 1_000_000n },
    { venueId: "" },
    { contractId: "" },
    { validUntil: Number.NaN },
    { tif: "FOK" },
    { extra: 1 },
  ];
  for (const i of intents)
    await refusedEverywhere(
      { ...VALID.intent, intent: { ...intent("A"), ...i } },
      `intent ${Object.keys(i).join()}`,
    );
  await refusedEverywhere({ ...VALID.attempt, attempt: 0 }, "attempt 0");
  await refusedEverywhere({ ...VALID.attempt, attempt: 1.5 }, "attempt 1.5");
  await refusedEverywhere({ ...VALID.cursor, seq: 1.5 }, "seq 1.5");
  await refusedEverywhere({ ...VALID.venue_state, status: "pending" }, "a status no venue gives");
  await refusedEverywhere(
    { ...VALID.baseline, positions: { [C]: 3 } },
    "a position that is a number",
  );
});

void test("EX-R: a seed log's writer cannot change a stop reason, a fill or a holding through what it kept", async () => {
  const reason = { toString: (): string => "edited" };
  assert.throws(() => memoryLog([{ type: "stop", reason: wrong(reason), at: T0 }]), /refused/);
  const fill = { ...FILL };
  const positions: Record<string, bigint> = { [C]: 3n };
  const seed: ExecEvent[] = [
    { ...VALID.baseline, positions },
    VALID.intent,
    { ...VALID.fill, fill },
  ];
  const log = memoryLog(seed);
  const s = fold(seed);
  Object.assign(fill, { qty: 900n });
  positions[C] = 900n;
  for (const st of [s, fold(await log.readAll())]) {
    assert.equal(st.orders.get("A")?.filledQty, 5n);
    assert.equal(st.fills.get("sim-a")?.[0]?.qty, 5n);
    assert.equal(st.baselines.get("sim-a")?.positions[C], 3n);
  }
});

void test("EX-R: a log with a second intent under one key is refused: it would forget the first one's attempts", () => {
  const log = [VALID.intent, VALID.attempt, VALID.timed_out];
  assert.equal(fold(log).orders.get("A")?.inDoubt, true);
  assert.throws(() => fold([...log, VALID.intent]), /second intent/);
});

void test("EX-R: each field is read once: an accessor or a proxy that answers differently later is not stored", () => {
  let asked = 0;
  const e = {
    ...VALID.fill,
    get fill(): VenueFill {
      asked += 1;
      return asked === 1 ? FILL : { ...FILL, qty: 900n };
    },
  };
  const c = copyEvent(e);
  assert.ok(c.type === "fill");
  assert.deepEqual([asked, c.fill.qty], [1, 5n]);
  const reads = new Map<string | symbol, number>();
  const lying = new Proxy(FILL, {
    get(t, p, r): unknown {
      reads.set(p, (reads.get(p) ?? 0) + 1);
      return Reflect.get(t, p, r);
    },
  });
  copyEvent({ ...VALID.fill, fill: lying });
  assert.ok([...reads.values()].every((n) => n === 1));
});

void test("EX-R: with a clock that gives no usable time, refusals and the stop are still logged, at the last usable time", async () => {
  let now = T0;
  const clock = { now: () => now };
  const e = await executor(clock, [venue(manualClock())]);
  for (const bad of [Number.NaN, Number.NEGATIVE_INFINITY, -1, wrong("now")]) {
    now = bad;
    const out = await e.submit(intent("A"));
    assert.ok(!out.accepted && out.reason === "clock_invalid");
  }
  const stop = await e.emergencyStop("test");
  assert.deepEqual(stop.unconfirmed, []);
  assert.ok(e.stopped);
  assert.ok((await e.log.readAll()).every((x) => x.at === T0));
  assert.deepEqual(e.state(), fold(await e.log.readAll()));
});

// ── Limits from the risk policy ──────────────────────────────────────────

/** Nothing of the caller's own but what must be given: loose enough never to bind. */
const LOOSE: ExecLimits = {
  maxOrderNotionalMicro: null,
  maxOpenOrders: 1_000,
  maxOpenNotionalMicro: null,
  maxPositionContracts: 1_000_000_000n,
};
const CASH = 10_000n * USD;
const caps = capsOf(policyLimitsAt(committedPolicy(), T0), CASH);
/** The most contracts whose worst case, fees included, fits an amount at one price. */
const fitting = (amount: bigint, price: bigint): bigint => {
  let n = amount / price;
  while (worstBuyMicro(sportsFees(), n, price) > amount) n -= 1n;
  return n;
};
const why = (o: Awaited<ReturnType<Awaited<ReturnType<typeof executor>>["submit"]>>): string =>
  o.accepted ? "accepted" : o.reason;
const rest = { tif: "GTC" as const, limitPriceMicro: 300_000n, validUntil: T0 + 60_000 };

void test("the caps are the committed policy's shares of capital, rounded down", () => {
  const l = limitsAt(T0, readPolicy());
  const of = (pct: number): bigint => (BigInt(Math.floor(pct * 1e6)) * CASH) / 1_000_000n;
  assert.deepEqual(caps, {
    position: of(l.maxPctPerPosition),
    day: of(l.maxPctPerDay),
    week: of(l.maxPctPerWeek),
    total: of(l.maxPctNflExposure),
  });
  assert.ok(caps.position > 0n && caps.position < CASH);
});

void test("a policy value that is not usable, or a limit nothing here checks, is an error, not a missing limit", () => {
  const p = committedPolicy();
  const withLimits = (over: object): typeof p => ({
    ...p,
    versions: p.versions.map((v) => ({ ...v, limits: { ...v.limits, ...over } })),
  });
  for (const bad of [Number.NaN, -0.01, 1.01, null, undefined, "0.02"])
    assert.throws(() => policyLimitsAt(withLimits({ maxPctPerPosition: bad }), T0), /not a share/);
  for (const k of [
    "maxPctPerFactor",
    "maxPctPerSignal",
    "maxPctPerVenue",
    "maxPctPerSettlementSource",
  ])
    assert.throws(() => policyLimitsAt(withLimits({ [k]: 0.5 }), T0), /cannot check/);
  assert.throws(() => policyLimitsAt(withLimits({ capitalFloorUsd: "x" }), T0), /floor/);
  const below = policyLimitsAt(withLimits({ capitalFloorUsd: 20_000 }), T0);
  assert.deepEqual(capsOf(below, CASH), { position: 0n, day: 0n, week: 0n, total: 0n });
});

void test("the executor applies the policy's per-position limit whatever the caller's own limits say", async () => {
  const v = venue(manualClock(), { cash: CASH });
  const e = await executor(manualClock(), [v], memoryLog(), { limits: LOOSE });
  const most = fitting(caps.position, 300_000n);
  assert.equal(
    why(await e.submit(intent("big", { ...rest, qty: most + 1n }))),
    "limit:policy_position",
  );
  assert.equal(v.truth().orders.length, 0);
  assert.equal(why(await e.submit(intent("fits", { ...rest, qty: most }))), "accepted");
  // The resting order holds the whole position: one more contract does not fit.
  assert.equal(why(await e.submit(intent("more", { ...rest, qty: 1n }))), "limit:policy_position");
});

void test("a policy given by the caller is ignored, and a caller's own limit can only be stricter", async () => {
  const v = venue(manualClock(), { cash: CASH });
  const p = committedPolicy();
  const open = {
    ...p,
    versions: p.versions.map((x) => ({ ...x, limits: { ...x.limits, maxPctPerPosition: 1 } })),
  };
  const e = await executor(manualClock(), [v], memoryLog(), {
    limits: LOOSE,
    ...({ policy: open, capitalMicro: 10n ** 15n } as object),
  });
  const over = fitting(caps.position, 300_000n) + 1n;
  assert.equal(why(await e.submit(intent("a", { ...rest, qty: over }))), "limit:policy_position");
  const strict = await executor(manualClock(), [v], memoryLog(), {
    limits: { ...LOOSE, maxOrderNotionalMicro: 3n * USD },
  });
  assert.equal(
    why(await strict.submit(intent("b", { ...rest, qty: 11n }))),
    "limit:max_order_notional",
  );
  assert.equal(why(await strict.submit(intent("c", { ...rest, qty: 10n }))), "accepted");
});

void test("the policy's daily and total limits hold across contracts and days, and a starting position counts at a dollar each", async () => {
  const clock = manualClock();
  const v = venue(clock, { cash: CASH });
  const e = await executor(clock, [v], memoryLog(), { limits: LOOSE });
  const qty = fitting(caps.position, 300_000n);
  const each = qty * 300_000n;
  /** Fill one new contract after another at 0.30 until one is refused. */
  const fillUp = async (from: string): Promise<{ n: number; reason: string }> => {
    for (let n = 0; n < 60; n++) {
      const c = `${from}${String(n)}`;
      v.setBook(c, [], lv([300_000, 1_000_000]));
      const out = await e.submit(
        intent(c, { ...rest, contractId: c, qty, validUntil: clock.now() + 1_000 }),
      );
      if (!out.accepted) return { n, reason: out.reason };
    }
    return assert.fail("nothing stopped the buying");
  };
  const first = await fillUp("d1-");
  assert.equal(first.reason, "limit:policy_day");
  assert.ok(BigInt(first.n) * each <= caps.day);
  clock.advance(86_400_000);
  const second = await fillUp("d2-");
  assert.equal(second.reason, "limit:policy_week");
  assert.ok(BigInt(first.n + second.n) * each <= caps.week);
  clock.advance(8 * 86_400_000);
  await fillUp("d3-");
  clock.advance(86_400_000);
  const last = await fillUp("d4-");
  assert.equal(last.reason, "limit:policy_total");
  await assertMatchesVenue(e, [v]);

  const w = venue(manualClock(), {
    cash: CASH,
    startingPositions: { [C]: caps.position / USD },
  });
  const f = await executor(manualClock(), [w], memoryLog(), { limits: LOOSE });
  assert.equal(why(await f.submit(intent("x", { ...rest, qty: 1n }))), "limit:policy_position");
  // A sell adds nothing: it is not held to a limit on buying.
  assert.equal(why(await f.submit(intent("y", { side: "sell", qty: 100n, ...rest }))), "accepted");
});

void test("a contract id that names an inherited property cannot get past the position limit", async () => {
  for (const id of ["constructor", "__proto__", "toString"]) {
    const v = venue(manualClock());
    v.setBook(id, [], lv([420_000, 100_000]));
    const e = await executor(manualClock(), [v], memoryLog(), {
      limits: { ...LIMITS, maxPositionContracts: 10n },
    });
    assert.equal(
      why(await e.submit(intent("a", { contractId: id, qty: 11n }))),
      "limit:max_position",
      id,
    );
    assert.equal(why(await e.submit(intent("b", { contractId: id, qty: 10n }))), "accepted");
    assert.equal(
      why(await e.submit(intent("c", { contractId: id, qty: 1n }))),
      "limit:max_position",
      id,
    );
  }
});

void test("120 seeded schedules with no dollar limit of the caller's: what the venues hold never passes the policy's position and daily limits", async () => {
  let refusals = 0;
  let fills = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const rng = seededRng(seed);
    const clock = manualClock();
    const vs = ["sim-a", "sim-b"].map((venueId) =>
      venue(clock, { venueId, cash: CASH / 2n, uniqueClientOrderIds: rng.chance(0.5) }),
    );
    let e = await executor(clock, vs, memoryLog(), { limits: LOOSE });
    const contracts = [C, "c2", "c3", "c4", "c5", "c6", "c7"];
    for (let i = 0; i < 30; i++) {
      const v = rng.pick(vs);
      const contractId = rng.pick(contracts);
      v.setBook(contractId, [], lv([200_000 + rng.int(40) * 10_000, 1 + rng.int(400)]));
      if (rng.chance(0.3))
        v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1 + rng.int(5) });
      if (rng.chance(0.3)) v.inject({ op: "submit", kind: "timeout", applied: rng.chance(0.5) });
      if (rng.chance(0.3)) v.inject({ op: "listEvents", kind: "outage" });
      const out = await e.submit(
        intent(`k${String(i)}`, {
          venueId: v.venueId,
          contractId,
          qty: BigInt(1 + rng.int(400)),
          limitPriceMicro: BigInt(300_000 + rng.int(40) * 10_000),
          tif: rng.chance(0.5) ? "IOC" : "GTC",
          validUntil: T0 + 60_000,
        }),
      );
      if (!out.accepted && out.reason.startsWith("limit:policy_")) refusals += 1;
      if (rng.chance(0.1)) await e.reconcile();
      if (rng.chance(0.1))
        e = await executor(clock, vs, memoryLog(await e.log.readAll()), { limits: LOOSE });
      // Read from the venues, not from the executor's own count: what was paid, and what every
      // order open there can still take at its limit.
      const used = new Map<string, bigint>();
      const add = (c: string, x: bigint): unknown => used.set(c, (used.get(c) ?? 0n) + x);
      for (const x of vs) {
        for (const f of x.truth().fills) add(f.contractId, f.qty * f.priceMicro + f.feeMicro);
        for (const o of x.truth().orders)
          if (o.status === "open")
            add(o.contractId, worstBuyMicro(x.feeParams, o.qty - o.filledQty, o.limitPriceMicro));
      }
      for (const [c, x] of used) assert.ok(x <= caps.position, `seed ${String(seed)}: ${c}`);
      assert.ok([...used.values()].reduce((a, x) => a + x, 0n) <= caps.day);
    }
    fills += vs.reduce((a, x) => a + x.truth().fills.length, 0);
    for (const v of vs) {
      v.landDelayed();
      v.clearFaults();
    }
    await e.reconcile();
    await e.reconcile();
    await assertMatchesVenue(e, vs);
  }
  assert.ok(refusals > 500, `only ${String(refusals)} policy refusals`);
  assert.ok(fills > 500, `only ${String(fills)} fills`);
});

// ── The router's contract and exposure checks ────────────────────────────

const quoteOf = (
  venueId: string,
  t: ContractTerms | null,
  price = 420_000,
  contractId = t?.spec.identity.contractId ?? C,
): RouterVenueInput => ({
  quote: {
    venueId,
    mode: "simulation",
    contractId,
    bids: lv([400_000, 1_000]),
    asks: lv([price, 1_000]),
    quotedAt: T0 - 100,
    expiresAt: T0 + 5_000,
    feeParams: sportsFees(),
    feeScheduleRef: "sports_fees_v3",
    settlementMs: 2_000,
  },
  terms: t,
  freeCashMicro: 10_000n * USD,
  freePositionContracts: 1_000n,
});
const req = (over: Partial<RouteRequest> = {}): RouteRequest => ({
  user: { id: "u1", eligible: true },
  venueAllowlist: ["sim-a", "sim-b", "sim-c"],
  contractId: C,
  asked: ASKED,
  exposure: account(),
  side: "buy",
  qty: 100n,
  limitPriceMicro: 500_000n,
  now: T0,
  venues: [quoteOf("sim-a", ASKED), quoteOf("sim-b", EQUIVALENT)],
  maxQuoteAgeMs: 2_000,
  maxSlippageMicro: null,
  maxSettlementMs: null,
  allowPartial: false,
  minFillQty: 0n,
  minSplitBenefitMicro: 0n,
  ...over,
});
const venuesOf = (d: RouteDecision): string[] =>
  d.kind === "route" ? d.legs.map((l) => l.venueId) : [];
const codeOf = (d: RouteDecision): string => (d.kind === "route" ? "route" : d.code);
const said = (d: RouteDecision, venueId: string | null, code: string): boolean =>
  d.reasons.some((r) => r.venueId === venueId && r.code === code && r.detail.length > 0);

const DIFFERENT = terms("kalshi", C, {}, (s) => ({
  ...s,
  edge: {
    ...s.edge,
    tie: { status: "known", value: { kind: "pays", yes: 0 }, source: "rules_text", note: null },
  },
}));
const AMBIGUOUS = terms("kalshi", C, { expiryMs: null });
const REFUSED: readonly (readonly [string, ContractTerms | null])[] = [
  ["not_equivalent", DIFFERENT],
  [
    "not_equivalent",
    terms("kalshi", C, { leg: "away" }, (s) => ({
      ...s,
      identity: { ...s.identity, outcome: { kind: "winner", teamKey: "syn:AWY" } },
    })),
  ],
  ["equivalence_ambiguous", AMBIGUOUS],
  ["equivalence_ambiguous", terms("polymarket", C, { settlementCurrency: null })],
  ["equivalence_unknown", null],
  ["equivalence_unknown", wrong({})],
  ["equivalence_unknown", wrong({ spec: { identity: { venue: "kalshi", contractId: C } } })],
];

void test("a venue whose contract is not equivalent, ambiguous or unknown is refused with its reason, however good its price", () => {
  for (const [code, t] of REFUSED) {
    const d = route(req({ venues: [quoteOf("sim-a", ASKED), quoteOf("sim-b", t, 100_000, C)] }));
    assert.deepEqual(venuesOf(d), ["sim-a"], code);
    assert.ok(said(d, "sim-b", code), `${code}: ${JSON.stringify(d.reasons)}`);
    assert.ok(said(d, null, "refused_venues_not_replaced"));
    const alone = route(req({ venues: [quoteOf("sim-b", t, 100_000, C)] }));
    assert.equal(codeOf(alone), "no_usable_venue");
    assert.ok(said(alone, "sim-b", code));
  }
});

void test("when the asked venue is refused, size does not move to a contract that is not equivalent", () => {
  const stale = quoteOf("sim-a", ASKED);
  const gone = { ...stale, quote: { ...stale.quote, expiresAt: T0 } };
  for (const [code, t] of REFUSED) {
    const d = route(req({ venues: [gone, quoteOf("sim-b", t, 100_000, C)] }));
    assert.equal(codeOf(d), "no_usable_venue");
    assert.ok(said(d, "sim-a", "quote_expired") && said(d, "sim-b", code));
  }
  // Nor when the good venue is too thin: the rest is left unrouted.
  const thin = quoteOf("sim-a", ASKED);
  const d = route(
    req({
      allowPartial: true,
      venues: [
        { ...thin, quote: { ...thin.quote, asks: lv([420_000, 30]) } },
        quoteOf("sim-b", DIFFERENT, 100_000),
      ],
    }),
  );
  assert.ok(d.kind === "route");
  assert.deepEqual([d.routedQty, d.unroutedQty, venuesOf(d)], [30n, 70n, ["sim-a"]]);
});

void test("an equivalent contract is routed to under its own id, and the trail says it stands in; USD against USDC is noted", async () => {
  const other = terms("kalshi", "KX-1", { settlementCurrency: "USDC" });
  const d = route(req({ venues: [quoteOf("sim-b", other)] }));
  assert.ok(d.kind === "route");
  assert.deepEqual(
    d.legs.map((l) => [l.venueId, l.contractId]),
    [["sim-b", "KX-1"]],
  );
  const note = d.reasons.find((r) => r.code === "equivalent_contract");
  assert.match(note?.detail ?? "", /USDC/);
  // The quote must be for the contract the terms describe.
  const swapped = route(req({ venues: [quoteOf("sim-b", other, 420_000, C)] }));
  assert.ok(said(swapped, "sim-b", "wrong_contract"));
  assert.equal(codeOf(swapped), "no_usable_venue");
  // The seam asks each venue for its own contract.
  const v = venue(manualClock(), { venueId: "sim-b", startingPositions: { "KX-1": 7n } });
  v.setBook("KX-1", [], lv([420_000, 9]));
  const { inputs } = await gatherVenueInputs([v], C, new Map([["sim-b", other]]));
  assert.deepEqual(
    inputs.map((i) => [i.quote.contractId, i.quote.asks[0]?.qty, i.freePositionContracts]),
    [["KX-1", 9n, 7n]],
  );
  const { inputs: bare } = await gatherVenueInputs([v], "constructor");
  assert.deepEqual([bare[0]?.terms, bare[0]?.freePositionContracts], [null, 0n]);
});

void test("the terms asked for must be those of the contract asked for", () => {
  for (const asked of [null, undefined, {}, terms("polymarket", "another")])
    assert.equal(codeOf(route(req({ asked: wrong(asked) }))), "invalid_request");
});

void test("an order over a policy limit is refused whole, with the limit named; one inside it is routed", () => {
  const l = limitsAt(T0, readPolicy());
  const ok = route(req());
  assert.ok(ok.kind === "route");
  const cost = Number(ok.expectedAllInMicro) / 1e6;
  assert.ok(said(ok, null, "exposure_ok"));
  // The equity at which this order is exactly at the per-position limit, and a little less.
  const edge = cost / l.maxPctPerPosition;
  assert.equal(codeOf(route(req({ exposure: account(edge * 1.001) }))), "route");
  const over = route(req({ exposure: account(edge * 0.99) }));
  assert.equal(codeOf(over), "exposure_limit");
  assert.ok(
    over.reasons.some((r) => r.code === "exposure_limit" && /maximum per position/.test(r.detail)),
  );
});

void test("two legs are one bet: splitting an order over equivalent contracts does not get it past the per-position limit", () => {
  const l = limitsAt(T0, readPolicy());
  const half = (v: RouterVenueInput): RouterVenueInput => ({
    ...v,
    quote: { ...v.quote, asks: lv([420_000, 50]) },
  });
  const venues = [half(quoteOf("sim-a", ASKED)), half(quoteOf("sim-b", EQUIVALENT))];
  const ok = route(req({ venues }));
  assert.ok(ok.kind === "route" && ok.legs.length === 2);
  const cost = Number(ok.expectedAllInMicro) / 1e6;
  const d = route(req({ venues, exposure: account((cost / l.maxPctPerPosition) * 0.75) }));
  assert.equal(codeOf(d), "exposure_limit");
});

void test("what the account already holds of the bet, on either venue, counts with the order", () => {
  const l = limitsAt(T0, readPolicy());
  const ok = route(req());
  assert.ok(ok.kind === "route");
  const cost = Number(ok.expectedAllInMicro) / 1e6;
  const equity = (cost / l.maxPctPerPosition) * 1.2;
  assert.equal(codeOf(route(req({ exposure: account(equity) }))), "route");
  for (const v of ["polymarket", "kalshi"]) {
    const d = route(
      req({ exposure: account(equity, [held({ venue: v, contracts: 60, cost: cost * 0.3 })]) }),
    );
    assert.equal(codeOf(d), "exposure_limit", v);
    assert.ok(d.reasons.some((r) => /maximum per position/.test(r.detail)));
  }
});

void test("an exposure check that cannot be computed is a refusal with its reason", () => {
  const good = account();
  const p = held();
  const bad: [string, unknown][] = [
    ["no account", null],
    ["left out", undefined],
    ["not an account", {}],
    ["no equity", { ...good, capital: { ...good.capital, equity: 0 } }],
    ["equity NaN", { ...good, capital: { ...good.capital, equity: Number.NaN } }],
    ["equity text", { ...good, capital: { ...good.capital, equity: "1000000" } }],
    ["equity infinite", { ...good, capital: { ...good.capital, equity: Infinity } }],
    ["cash negative", { ...good, capital: { ...good.capital, cash: -1 } }],
    ["positions not a list", { ...good, positions: null }],
    ["a null position", { ...good, positions: [null] }],
    ["cost NaN", { ...good, positions: [{ ...p, cost: Number.NaN }] }],
    ["cost negative", { ...good, positions: [{ ...p, cost: -500 }] }],
    ["opened NaN", { ...good, positions: [{ ...p, openedAt: Number.NaN }] }],
    ["no game", { ...good, games: new Map() }],
    ["games not a map", { ...good, games: { [GAME.gameId]: GAME } }],
    ["another game's teams", { ...good, games: new Map([[GAME.gameId, { ...GAME, home: "x" }]]) }],
    ["probability", { ...good, pHome: new Map([[GAME.gameId, Number.NaN]]) }],
  ];
  for (const [what, exposure] of bad) {
    const d = route(req({ exposure: wrong(exposure) }));
    assert.equal(codeOf(d), "exposure_unknown", what);
    assert.ok(said(d, null, "exposure_unknown"), what);
  }
  // A Draw does not pay on one of the two teams: exposure cannot state it, so it is refused.
  const draw = terms("polymarket", C, { leg: "draw", outcomes: "three_way" }, drawSpec);
  const d = route(req({ asked: draw, venues: [quoteOf("sim-a", draw)] }));
  assert.equal(codeOf(d), "exposure_unknown");
});

void test("a sell is accepted only for what the account holds, counted once over all legs, even when a limit is passed", () => {
  const sell = (contracts: number, equity: number, qty = 100n): RouteDecision =>
    route(
      req({
        side: "sell",
        limitPriceMicro: 300_000n,
        qty,
        venues: [quoteOf("sim-a", ASKED)],
        exposure: account(equity, [held({ contracts, cost: 50 })]),
      }),
    );
  assert.equal(codeOf(sell(100, 1_000_000)), "route");
  assert.equal(codeOf(sell(100, 60)), "route");
  assert.equal(codeOf(sell(99, 1_000_000)), "exposure_unknown");
  const thin = (v: RouterVenueInput): RouterVenueInput => ({
    ...v,
    quote: { ...v.quote, bids: lv([400_000, 50]) },
  });
  // Each venue's contract must be held in its own right.
  const both = (a: number, b: number): RouteDecision =>
    route(
      req({
        side: "sell",
        limitPriceMicro: 300_000n,
        venues: [thin(quoteOf("sim-a", ASKED)), thin(quoteOf("sim-b", EQUIVALENT))],
        exposure: account(1_000_000, [
          held({ contracts: a }),
          held({ venue: "kalshi", contracts: b }),
        ]),
      }),
    );
  assert.equal(codeOf(both(50, 50)), "route");
  assert.equal(codeOf(both(100, 49)), "exposure_unknown");
  // Two legs of one listing cannot each sell the same holding.
  const listing = { venue: "polymarket", contractId: C };
  const leg = { listing, qty: 50n, worstMicro: 0n };
  const twice = (contracts: number): string =>
    exposureAnswer(
      { side: "sell", asked: ASKED, legs: [leg, leg], listings: [listing] },
      account(1_000_000, [held({ contracts })]),
      T0,
    ).code;
  assert.deepEqual([twice(100), twice(99)], ["exposure_ok", "exposure_unknown"]);
});

void test("the router reads each value once: accessors and proxies cannot change it between the check and the use", () => {
  let asked = 0;
  const e = account(100);
  const d = route(
    req({
      exposure: {
        ...e,
        get capital() {
          asked += 1;
          return asked === 1 ? e.capital : account(1e9).capital;
        },
      },
    }),
  );
  assert.deepEqual([asked, codeOf(d)], [1, "exposure_limit"]);
  let reads = 0;
  const input = quoteOf("sim-b", DIFFERENT, 100_000);
  const lying = new Proxy(input, {
    get(t, p, r): unknown {
      if (p === "terms") {
        reads += 1;
        return reads === 1 ? DIFFERENT : EQUIVALENT;
      }
      return Reflect.get(t, p, r);
    },
  });
  const f = route(req({ venues: [lying] }));
  assert.deepEqual([reads, codeOf(f)], [1, "no_usable_venue"]);
  const cycle: Record<string, unknown> = {};
  cycle["self"] = cycle;
  for (const hostile of [cycle, () => 1, Symbol("x")])
    assert.equal(codeOf(route(req({ exposure: wrong(hostile) }))), "invalid_request");
  assert.equal(codeOf(route(wrong(null))), "invalid_request");
});

void test("400 seeded requests: a route uses only contracts that passed, and fits the policy", () => {
  const l = limitsAt(T0, readPolicy());
  const pool: readonly (ContractTerms | null)[] = [ASKED, EQUIVALENT, ...REFUSED.map(([, t]) => t)];
  const seen = { route: 0, exposure_limit: 0, no_usable_venue: 0 };
  const rng = seededRng(20261223);
  for (let n = 0; n < 400; n++) {
    const given = new Map(["sim-a", "sim-b", "sim-c"].map((v) => [v, rng.pick(pool)]));
    const equity = 1_000 + rng.int(8_000);
    const prior = rng.chance(0.5) ? rng.int(40) : 0;
    const d = route(
      req({
        qty: BigInt(1 + rng.int(300)),
        allowPartial: true,
        venues: [...given].map(([v, t]) => quoteOf(v, t, 100_000 + rng.int(35) * 10_000, C)),
        exposure: account(equity, prior > 0 ? [held({ cost: prior, contracts: 100 })] : []),
      }),
    );
    if (Object.hasOwn(seen, codeOf(d))) seen[codeOf(d) as keyof typeof seen] += 1;
    if (d.kind !== "route") continue;
    for (const leg of d.legs)
      assert.ok([ASKED, EQUIVALENT].includes(wrong(given.get(leg.venueId))));
    const cost = prior + Number(d.expectedAllInMicro) / 1e6;
    assert.ok(cost <= l.maxPctPerPosition * equity * (1 + 1e-6), `request ${String(n)}`);
  }
  assert.ok(
    Object.values(seen).every((x) => x > 30),
    JSON.stringify(seen),
  );
});
