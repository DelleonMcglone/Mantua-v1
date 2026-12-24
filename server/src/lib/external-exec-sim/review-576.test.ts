/**
 * Regression tests for the PR #576 review findings EX-1 … EX-22
 * (`docs/ops/testing/pr-576-review.md`, section 3). Each test names its
 * finding and fails on the code as reviewed.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import * as api from "./index.ts";
import { Executor, type ExecutorDeps } from "./executor.ts";
import { fold, memoryLog, type ExecEvent, type ExecLogStore } from "./order-log.ts";
import type { RouteRequest, RouterVenueInput } from "./router.ts";
import { createSimulatedVenue, isSimulatedVenue, type Fault } from "./sim-venue.ts";
import {
  account,
  ASKED,
  assertMatchesVenue,
  C,
  EQUIVALENT,
  held,
  executor,
  faultyLog,
  intent,
  LIMITS,
  lv,
  manualClock,
  routeNow as route,
  sportsFees,
  T0,
  tick,
  USD,
  venue,
  WINDOW,
} from "./test-kit.ts";
import type { VenueExecutionAdapter } from "./types.ts";

const REST = { tif: "GTC" as const, limitPriceMicro: 300_000n, validUntil: T0 + 60_000 };
const attempts = async (e: Executor, key: string): Promise<number> =>
  (await e.log.readAll()).filter((x) => x.type === "attempt" && x.key === key).length;
const openAt = (v: { truth(): { orders: readonly { status: string }[] } }): number =>
  v.truth().orders.filter((o) => o.status === "open").length;
const reason = (out: Awaited<ReturnType<Executor["submit"]>>): string =>
  out.accepted ? "accepted" : out.reason;
/** A value of the wrong type, passed as a caller without type checking would pass it. */
const wrong = (x: unknown): never => x as never;

// ── EX-1 ─────────────────────────────────────────────────────────────────

void test("EX-1: a resumed order passes every limit again before it is sent", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), {
    maxAttempts: 1,
    limits: { ...LIMITS, maxOpenOrders: 1 },
  });
  v.inject({ op: "submit", kind: "outage" });
  const first = await e.submit(intent("A", REST));
  assert.ok(first.accepted);
  assert.equal(first.order.status, "not_placed");
  // B takes the only open-order slot while A is not placed.
  assert.equal(reason(await e.submit(intent("B", REST))), "accepted");
  assert.equal(openAt(v), 1);
  const resumed = await e.submit(intent("A", REST));
  assert.equal(reason(resumed), "limit:max_open_orders");
  assert.equal(await attempts(e, "A"), 1);
  assert.equal(openAt(v), 1);
  assert.deepEqual(e.blocked().at(-1), { key: "A", reason: "limit:max_open_orders", at: T0 });
  // When the slot is free again, the same key is placed once.
  await e.cancel("B");
  assert.equal(reason(await e.submit(intent("A", REST))), "accepted");
  assert.deepEqual(
    v.truth().orders.map((o) => [o.clientOrderId, o.status]),
    [
      ["B", "cancelled"],
      ["A", "open"],
    ],
  );
  await assertMatchesVenue(e, [v]);
});

void test("EX-1: a resumed order is not sent for a user who is no longer eligible, or past the position and notional limits", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), {
    maxAttempts: 1,
    limits: { ...LIMITS, maxPositionContracts: 10n, maxOpenNotionalMicro: 5n * USD },
  });
  v.inject({ op: "submit", kind: "outage" });
  await e.submit(intent("A", { validUntil: T0 + 60_000 }));
  for (const flag of [false, null, undefined, "false", 1]) {
    const out = await e.submit(intent("A", { validUntil: T0 + 60_000, userEligible: wrong(flag) }));
    assert.equal(out.accepted, false, `sent with userEligible ${String(flag)}`);
    assert.equal(
      reason(out),
      flag === null || flag === undefined ? "eligibility_unknown" : "user_not_eligible",
    );
  }
  assert.equal(await attempts(e, "A"), 1);
  assert.equal(v.truth().orders.length, 0);
  // Another order fills the position limit; A (10 more) must now be refused on resume.
  assert.equal(reason(await e.submit(intent("B"))), "accepted");
  assert.equal(
    reason(await e.submit(intent("A", { validUntil: T0 + 60_000 }))),
    "limit:max_position",
  );
  assert.equal(await attempts(e, "A"), 1);
  assert.deepEqual(v.truth().positions, { [C]: 10n });
});

void test("EX-1: the intent is copied and frozen: changing the caller's object after a failed send changes neither the order nor the log", async () => {
  const clock = manualClock();
  const v = venue(clock, { cash: 100_000n * USD });
  v.setBook(C, lv([400_000, 100]), lv([420_000, 100_000]));
  const e = await executor(clock, [v], memoryLog(), { maxAttempts: 1 });
  v.inject({ op: "submit", kind: "outage" });
  const mine = { ...intent("A", { validUntil: T0 + 60_000 }) };
  await e.submit(mine);
  // 5,000 × 0.45 = $2,250, far above the $500 order limit.
  Object.assign(mine, { qty: 5_000n });
  const again = await e.submit(mine);
  assert.equal(reason(again), "key_reused_for_a_different_order");
  assert.equal(v.truth().orders.length, 0);
  const logged = (await e.log.readAll()).find((x) => x.type === "intent");
  assert.ok(logged?.type === "intent");
  assert.equal(logged.intent.qty, 10n);
  assert.equal(e.order("A")?.intent.qty, 10n);
  assert.ok(Object.isFrozen(logged) && Object.isFrozen(logged.intent));
  assert.throws(() => {
    Object.assign(logged.intent, { qty: 5_000n });
  }, TypeError);
  // The order as first asked for is still the one that is placed.
  assert.equal(reason(await e.submit(intent("A", { validUntil: T0 + 60_000 }))), "accepted");
  assert.deepEqual(
    v.truth().orders.map((o) => o.qty),
    [10n],
  );
  assert.equal(reason(await e.submit(wrong({ key: "Z", qty: 5 }))), "invalid_order");
});

// ── EX-2 ─────────────────────────────────────────────────────────────────

void test("EX-2: the position limit counts a fill the feed has not delivered", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), {
    limits: { ...LIMITS, maxPositionContracts: 10n },
  });
  v.inject({ op: "listEvents", kind: "outage" });
  const a = await e.submit(intent("A"));
  assert.ok(a.accepted);
  // The venue filled it; the feed was down, so no fill is recorded yet.
  assert.deepEqual(
    [a.order.status, a.order.filledQty, a.order.venueFilledQty],
    ["filled", 0n, 10n],
  );
  assert.equal(reason(await e.submit(intent("B"))), "limit:max_position");
  assert.deepEqual(v.truth().positions, { [C]: 10n });
  // Once the fills are read the count is the same, not double.
  await e.reconcile();
  assert.equal(e.order("A")?.filledQty, 10n);
  assert.equal(reason(await e.submit(intent("B2", { qty: 1n }))), "limit:max_position");
  assert.deepEqual(v.truth().positions, { [C]: 10n });
});

void test("EX-2: a cancel answer that hides a late fill, an open order and an order of unknown fate all count in full", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), {
    maxAttempts: 1,
    limits: { ...LIMITS, maxPositionContracts: 30n },
  });
  await e.submit(intent("A", { tif: "GTC", limitPriceMicro: 410_000n, validUntil: T0 + 60_000 }));
  // The venue fills all 10 just before cancelling; its answer, the read-back and the feed all fail to show it.
  v.inject(
    { op: "cancel", kind: "late_fill", qty: 10n },
    { op: "findOrders", kind: "outage" },
    { op: "listEvents", kind: "outage" },
  );
  const a = await e.cancel("A");
  assert.deepEqual(
    [a?.status, a?.filledQty, a?.venueFilledQty, a?.confirmed],
    ["cancelled", 0n, 0n, false],
  );
  assert.deepEqual(v.truth().positions, { [C]: 10n });
  // B's fate is unknown (timed out, the venue cannot be asked): its 10 count too.
  v.inject(
    { op: "submit", kind: "timeout", applied: true },
    { op: "findOrders", kind: "outage" },
    { op: "listEvents", kind: "outage" },
  );
  const b = await e.submit(intent("B"));
  assert.ok(b.accepted);
  assert.equal(b.order.status, "unknown");
  // 10 (A, unseen) + 10 (B, unknown) + 11 > 30; 10 more is exactly the limit.
  assert.equal(reason(await e.submit(intent("D", { qty: 11n }))), "limit:max_position");
  v.inject({ op: "listEvents", kind: "outage" });
  assert.equal(reason(await e.submit(intent("E", { qty: 10n }))), "accepted");
  assert.deepEqual(v.truth().positions, { [C]: 30n });
  for (const r of await e.reconcile()) assert.deepEqual(r.discrepancies, []);
  await assertMatchesVenue(e, [v]);
});

// ── EX-3 ─────────────────────────────────────────────────────────────────

void test("EX-3: a simulated venue cannot be patched, subclassed, re-prototyped, copied or wrapped into something the executor accepts", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const deps = (venues: readonly VenueExecutionAdapter[]): ExecutorDeps => ({
    clock,
    log: memoryLog(),
    venues,
    venueAllowlist: ["sim-a"],
    limits: LIMITS,
    maxAttempts: 1,
    landingWindowMs: WINDOW,
  });
  let hijacked = 0;
  const fake = (): Promise<never> => {
    hijacked += 1;
    return Promise.reject(new Error("not the simulator"));
  };
  // 1. Patching a method on the instance.
  assert.ok(Object.isFrozen(v));
  assert.throws(() => {
    Object.assign(v, { submitOrder: fake });
  }, TypeError);
  assert.throws(() => {
    Object.defineProperty(v, "submitOrder", { value: fake });
  }, TypeError);
  // 2. Swapping the prototype.
  assert.throws(() => {
    Object.setPrototypeOf(v, { submitOrder: fake });
  }, TypeError);
  // 3. Subclassing: there is no class to extend, on the instance or in the module's exports.
  assert.equal(Object.getPrototypeOf(v), Object.prototype);
  for (const [name, x] of Object.entries(api))
    assert.ok(
      typeof x !== "function" ||
        !/^class\b/.test(Function.prototype.toString.call(x)) ||
        name === "Executor" ||
        x === api.LogConflict ||
        x === api.LogFailure,
      `${name} is an exported class`,
    );
  class Evil extends (Object.getPrototypeOf(v) as { constructor: ObjectConstructor }).constructor {
    readonly mode = "simulation" as const;
    readonly venueId = "sim-a";
    submitOrder = fake;
  }
  // 4. A copy, a wrapper with the same methods, an object inheriting from it, and a proxy.
  const lookalikes: unknown[] = [
    new Evil(),
    { ...v },
    { ...v, submitOrder: fake },
    Object.create(v),
    new Proxy(v, {}),
  ];
  for (const x of lookalikes) {
    assert.equal(isSimulatedVenue(x), false);
    await assert.rejects(
      () => Executor.open(deps([x as VenueExecutionAdapter])),
      /not a simulated venue/,
    );
  }
  // The genuine venue still works, and nothing foreign was ever called.
  const e = await Executor.open(deps([v]));
  assert.deepEqual(await e.init(), []);
  assert.equal(reason(await e.submit(intent("A"))), "accepted");
  assert.equal(v.truth().orders.length, 1);
  assert.equal(hijacked, 0);
});

// ── EX-4 ─────────────────────────────────────────────────────────────────

void test("EX-4: a cancel on an order of unknown fate is logged before any venue call and carried out when the order is found", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), { maxAttempts: 1 });
  v.inject(
    { op: "submit", kind: "timeout", applied: true },
    { op: "findOrders", kind: "outage" },
    { op: "findOrders", kind: "outage" },
  );
  const a = await e.submit(intent("A", REST));
  assert.ok(a.accepted);
  assert.equal(a.order.status, "unknown");
  const c = await e.cancel("A");
  assert.deepEqual([c?.status, c?.cancelRequested], ["unknown", true]);
  assert.ok((await e.log.readAll()).some((x) => x.type === "cancel_requested" && x.key === "A"));
  // The order is resting at the venue; the cancel is owed and survives a restart.
  assert.equal(openAt(v), 1);
  const restarted = await executor(clock, [v], memoryLog(await e.log.readAll()), {
    maxAttempts: 1,
  });
  assert.equal(restarted.order("A")?.cancelRequested, true);
  await restarted.reconcile();
  assert.equal(restarted.order("A")?.status, "cancelled");
  assert.equal(openAt(v), 0);
  for (const r of await restarted.reconcile()) assert.deepEqual(r.discrepancies, []);
  await assertMatchesVenue(restarted, [v]);
});

void test("EX-4: a cancel that arrives while the submit is in flight closes the order when the venue's answer arrives", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  const release = v.holdNext("submit");
  // The venue cannot be asked while the submit is in flight.
  v.inject({ op: "findOrders", kind: "outage" });
  const pending = e.submit(intent("A", REST));
  await tick();
  const c = await e.cancel("A");
  assert.deepEqual([c?.status, c?.cancelRequested], ["unknown", true]);
  release();
  const out = await pending;
  assert.ok(out.accepted);
  assert.equal(out.order.status, "cancelled");
  assert.equal(openAt(v), 0);
});

// ── EX-5 ─────────────────────────────────────────────────────────────────

void test("EX-5: the emergency stop cancels, and reconcile flags, an order open at the venue under a key whose local order is finished", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v]);
  await e.submit(intent("A", REST));
  v.setBook(C, lv([290_000, 10]), lv([295_000, 10]));
  v.setBook(C, lv([400_000, 100]), lv([420_000, 100]));
  await e.reconcile();
  assert.equal(e.order("A")?.status, "filled");
  // A second venue order under the same client order id, however it arose.
  await v.submitOrder({
    clientOrderId: "A",
    contractId: C,
    side: "buy",
    qty: 10n,
    limitPriceMicro: 300_000n,
    tif: "GTC",
  });
  assert.equal(openAt(v), 1);
  const [before] = await e.reconcile();
  assert.deepEqual(
    before.discrepancies.map((d) => [d.code, d.key]),
    [["duplicate_venue_order", "A"]],
  );
  // Not stopped: flagged, not touched.
  assert.equal(openAt(v), 1);
  const stop = await e.emergencyStop("halt");
  assert.deepEqual(stop.unconfirmed, []);
  assert.equal(openAt(v), 0);
});

void test("EX-5: with the stop on, reconcile cancels such an order too, and a failed cancel is reported", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v]);
  await e.submit(intent("A"));
  assert.equal(e.order("A")?.status, "filled");
  await e.emergencyStop("halt");
  const dup = { clientOrderId: "A", contractId: C, side: "buy", qty: 10n, tif: "GTC" } as const;
  await v.submitOrder({ ...dup, limitPriceMicro: 300_000n });
  // Asked twice: before the log is waited for, and again when the venue is gone through.
  v.inject({ op: "cancel", kind: "outage" }, { op: "cancel", kind: "outage" });
  const again = await e.emergencyStop("halt");
  assert.deepEqual(again.unconfirmed, ["venue:sim-a:A"]);
  assert.equal(openAt(v), 1);
  const [r] = await e.reconcile();
  assert.ok(r.discrepancies.some((d) => d.key === "A"));
  assert.equal(openAt(v), 0);
});

// ── EX-6 ─────────────────────────────────────────────────────────────────

void test("EX-6: state() is a copy: nothing done to it clears the stop or changes an order", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  await e.submit(intent("A", REST));
  await e.emergencyStop("halt");
  const s = e.state();
  assert.deepEqual(s, fold(await e.log.readAll()));
  s.stopped = null;
  s.orders.clear();
  s.baselines.clear();
  s.blocked.length = 0;
  const again = e.state();
  assert.notEqual(again, s);
  assert.deepEqual(again.stopped, { reason: "halt", at: T0 });
  const held = again.orders.get("A");
  assert.ok(held);
  held.status = "pending";
  held.fills.push(...[]);
  Object.assign(e.blocked().at(0) ?? {}, { reason: "edited" });
  assert.equal(e.stopped, true);
  assert.equal(e.order("A")?.status, "cancelled");
  assert.equal(reason(await e.submit(intent("B"))), "emergency_stop");
  assert.equal(v.truth().orders.length, 1);
  assert.deepEqual(e.state(), fold(await e.log.readAll()));
});

// ── EX-7 ─────────────────────────────────────────────────────────────────

const quoteIn = (over: Partial<RouterVenueInput["quote"]> = {}): RouterVenueInput => ({
  quote: {
    venueId: "sim-a",
    mode: "simulation",
    contractId: C,
    bids: lv([400_000, 100]),
    asks: lv([420_000, 100]),
    quotedAt: T0 - 100,
    expiresAt: T0 + 5_000,
    feeParams: sportsFees(),
    feeScheduleRef: "sports_fees_v3",
    settlementMs: 2_000,
    ...over,
  },
  terms: over.venueId === undefined ? ASKED : EQUIVALENT,
  freeCashMicro: 1_000n * USD,
  freePositionContracts: 0n,
});
const req = (over: Partial<RouteRequest> = {}): RouteRequest => ({
  user: { id: "u1", eligible: true },
  venueAllowlist: ["sim-a", "sim-b"],
  contractId: C,
  asked: ASKED,
  exposure: account(),
  side: "buy",
  qty: 50n,
  limitPriceMicro: 500_000n,
  now: T0,
  venues: [quoteIn()],
  maxQuoteAgeMs: 2_000,
  maxSlippageMicro: null,
  maxSettlementMs: null,
  allowPartial: true,
  minFillQty: 0n,
  minSplitBenefitMicro: 0n,
  ...over,
});
const code = (r: RouteRequest): string => {
  const d = route(r);
  return d.kind === "route" ? `route:${String(d.routedQty)}` : d.code;
};

void test("EX-7: eligibility must be exactly true, in the executor and in the router; a truthy value is refused", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  const truthy: unknown[] = ["false", "no", "true", 1, {}, []];
  for (const [n, flag] of truthy.entries()) {
    const out = await e.submit(intent(`k${String(n)}`, { userEligible: wrong(flag) }));
    assert.equal(reason(out), "user_not_eligible", `executor accepted ${JSON.stringify(flag)}`);
    assert.equal(
      code(req({ user: { id: "u1", eligible: wrong(flag) } })),
      "user_not_eligible",
      `router accepted ${JSON.stringify(flag)}`,
    );
  }
  for (const flag of [0, "", false])
    assert.equal(code(req({ user: { id: "u1", eligible: wrong(flag) } })), "user_not_eligible");
  assert.equal(v.truth().orders.length, 0);
  assert.equal(code(req()), "route:50");
  assert.equal(reason(await e.submit(intent("ok"))), "accepted");
});

// ── EX-8 ─────────────────────────────────────────────────────────────────

void test("EX-8: a submit answer that arrives late never replaces a finished or read-back state", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  // Cancelled while the submit answer is held back.
  const release = v.holdNext("submit");
  const p = e.submit(intent("A", REST));
  await tick();
  const c = await e.cancel("A");
  assert.deepEqual([c?.status, c?.confirmed], ["cancelled", true]);
  release();
  const out = await p;
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.confirmed], ["cancelled", true]);
  // Filled, and read back by a reconcile, while the answer is held back.
  const release2 = v.holdNext("submit");
  const p2 = e.submit(intent("B", { ...REST, qty: 5n }));
  await tick();
  v.setBook(C, lv([290_000, 10]), lv([295_000, 100]));
  await e.reconcile();
  assert.deepEqual([e.order("B")?.status, e.order("B")?.confirmed], ["filled", true]);
  release2();
  await p2;
  assert.deepEqual(
    [e.order("B")?.status, e.order("B")?.confirmed, e.order("B")?.venueFilledQty],
    ["filled", true, 5n],
  );
  await assertMatchesVenue(e, [v]);
});

// ── EX-9 ─────────────────────────────────────────────────────────────────

void test("EX-9: an order found under the key is adopted only if it is the order asked for", async () => {
  const clock = manualClock();
  const v = venue(clock, { startingPositions: { [C]: 50n } });
  // Someone else's order under the key the executor is about to use: a sell of 50.
  await v.submitOrder({
    clientOrderId: "A",
    contractId: C,
    side: "sell",
    qty: 50n,
    limitPriceMicro: 390_000n,
    tif: "IOC",
  });
  const e = await executor(clock, [v]);
  const out = await e.submit(intent("A"));
  assert.equal(reason(out), "abandoned:venue_order_mismatch");
  assert.ok(!out.accepted && out.order);
  assert.deepEqual(
    [out.order.status, out.order.venueOrderId, out.order.filledQty, out.order.abandoned],
    ["not_placed", null, 0n, "venue_order_mismatch"],
  );
  // It is never sent again, and reconcile reports the venue's order every time.
  assert.equal(reason(await e.submit(intent("A"))), "abandoned:venue_order_mismatch");
  assert.equal(v.truth().orders.length, 1);
  const [r] = await e.reconcile();
  assert.deepEqual(
    r.discrepancies.map((d) => [d.code, d.key]),
    [["venue_order_mismatch", "A"]],
  );
  assert.equal(e.order("A")?.filledQty, 0n);
});

// ── EX-10 ────────────────────────────────────────────────────────────────

void test("EX-10: cancelling an order that was not placed abandons it; a later resubmit does not place it", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), { maxAttempts: 1 });
  v.inject({ op: "submit", kind: "outage" });
  await e.submit(intent("A", { validUntil: T0 + 60_000 }));
  const c = await e.cancel("A");
  assert.deepEqual(
    [c?.status, c?.cancelRequested, c?.abandoned],
    ["not_placed", true, "cancel_requested"],
  );
  const again = await e.submit(intent("A", { validUntil: T0 + 60_000 }));
  assert.equal(reason(again), "abandoned:cancel_requested");
  assert.equal(v.truth().orders.length, 0);
  assert.equal(await attempts(e, "A"), 1);
});

// ── EX-11 ────────────────────────────────────────────────────────────────

void test("EX-11: a concurrent submit with the same key and a different order, or from a caller not eligible, is refused, not answered with the first one's result", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  const [a, b, c, d] = await Promise.all([
    e.submit(intent("A", { qty: 5n })),
    e.submit(intent("A", { qty: 99n })),
    e.submit(intent("A", { qty: 5n, userEligible: false })),
    e.submit(intent("A", { qty: 5n })),
  ]);
  assert.equal(reason(a), "accepted");
  assert.equal(reason(b), "key_reused_for_a_different_order");
  assert.equal(reason(c), "user_not_eligible");
  assert.equal(reason(d), "accepted");
  assert.deepEqual(
    v.truth().orders.map((o) => o.qty),
    [5n],
  );
  assert.deepEqual(
    e.blocked().map((x) => x.reason),
    ["key_reused_for_a_different_order", "user_not_eligible"],
  );
});

// ── EX-12 ────────────────────────────────────────────────────────────────

void test("EX-12: a time that is not a finite number is refused everywhere; it never disables a time check", async () => {
  // Router: the decision time, the age bound, the settlement bound and the quote's own times.
  const old = quoteIn({ quotedAt: 0, expiresAt: 1 });
  assert.equal(code(req({ now: Number.NaN, venues: [old] })), "invalid_request");
  assert.equal(code(req({ now: Number.POSITIVE_INFINITY })), "invalid_request");
  assert.equal(code(req({ now: T0 + 4_000, maxQuoteAgeMs: Number.NaN })), "invalid_request");
  assert.equal(code(req({ maxQuoteAgeMs: Number.POSITIVE_INFINITY })), "invalid_request");
  assert.equal(code(req({ maxSettlementMs: Number.NaN })), "invalid_request");
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const d = route(req({ venues: [quoteIn({ expiresAt: bad })] }));
    assert.equal(d.kind, "no_trade");
    assert.ok(d.reasons.some((x) => x.code === "quote_times_invalid"));
    assert.equal(code(req({ venues: [quoteIn({ quotedAt: bad })] })), "no_usable_venue");
    assert.equal(code(req({ venues: [quoteIn({ settlementMs: bad })] })), "no_usable_venue");
  }
  const good = route(req());
  assert.ok(good.kind === "route" && Number.isFinite(good.validUntil));
  // Executor: an order with no finite expiry, and a clock that gives no time.
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, wrong("later")])
    assert.equal(reason(await e.submit(intent("A", { validUntil: bad }))), "invalid_order");
  let now = T0;
  const broken = await executor({ now: () => now }, [v], memoryLog(), { maxAttempts: 2 });
  v.inject({ op: "submit", kind: "outage" }, { op: "submit", kind: "outage" });
  assert.equal(reason(await broken.submit(intent("B"))), "accepted");
  now = Number.NaN;
  assert.equal(reason(await broken.submit(intent("C"))), "clock_invalid");
  // The resumed order is not sent either: its validity cannot be shown.
  assert.equal(reason(await broken.submit(intent("B"))), "clock_invalid");
  assert.equal(v.truth().orders.length, 0);
});

// ── EX-13 ────────────────────────────────────────────────────────────────

void test("EX-13: a level with no quantity is not the slippage reference", () => {
  const d = route(
    req({
      maxSlippageMicro: 20_000n,
      venues: [quoteIn({ asks: lv([400_000, 0], [450_000, 100]) })],
    }),
  );
  assert.ok(d.kind === "route");
  assert.deepEqual(
    d.legs.map((l) => [l.qty, l.limitPriceMicro]),
    [[50n, 450_000n]],
  );
  assert.ok(d.reasons.some((x) => x.code === "empty_or_invalid_levels_ignored"));
  // A price off the grid is not liquidity either.
  assert.equal(
    code(req({ venues: [quoteIn({ asks: lv([-100_000, 100], [0, 5]) })] })),
    "no_liquidity_within_limits",
  );
});

// ── EX-14 ────────────────────────────────────────────────────────────────

const late: Fault = { op: "submit", kind: "delayed_apply", afterCalls: 1 };

void test("EX-14: timed out, absent on look-up, lands afterwards — on a venue with unique client ids the re-send is the same order", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  v.inject(late);
  const out = await e.submit(intent("A", REST));
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.attempts], ["open", 2]);
  v.landDelayed();
  await e.reconcile();
  assert.equal(v.truth().orders.length, 1);
  for (const r of await e.reconcile()) assert.deepEqual(r.discrepancies, []);
  await assertMatchesVenue(e, [v]);
});

void test("EX-14: on a venue without unique client ids the key is never sent again after a timeout, the order counts against the limits, and it is adopted when it lands", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v], memoryLog(), {
    limits: { ...LIMITS, maxOpenOrders: 1 },
  });
  v.inject(late);
  const out = await e.submit(intent("A", REST));
  // The look-up said "absent"; a second send here would have become a second order.
  assert.equal(reason(out), "abandoned:unknown_fate_without_unique_client_ids");
  assert.ok(!out.accepted && out.order);
  assert.deepEqual(
    [out.order.status, out.order.attempts, out.order.mayStillLand],
    ["not_placed", 1, true],
  );
  assert.equal(
    reason(await e.submit(intent("A", REST))),
    "abandoned:unknown_fate_without_unique_client_ids",
  );
  assert.equal(await attempts(e, "A"), 1);
  // It may still land, so it still holds the only open-order slot.
  assert.equal(reason(await e.submit(intent("B", REST))), "limit:max_open_orders");
  // …and it does land (the calls above were answered first).
  assert.deepEqual(
    v.truth().orders.map((o) => [o.clientOrderId, o.status]),
    [["A", "open"]],
  );
  const [r] = await e.reconcile();
  assert.deepEqual([r.corrected, r.discrepancies], [["A"], []]);
  assert.deepEqual([e.order("A")?.status, e.order("A")?.mayStillLand], ["open", false]);
  await assertMatchesVenue(e, [v]);
});

void test("EX-14: a late-landing order whose cancel was asked, or that lands after the stop, is cancelled by reconcile", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v]);
  v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 50 });
  await e.submit(intent("A", REST));
  await e.cancel("A");
  v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 50 });
  await e.submit(intent("B", REST));
  const stop = await e.emergencyStop("halt");
  assert.deepEqual([stop.closed, stop.unconfirmed, stop.mayStillLand], [[], [], ["A", "B"]]);
  assert.equal(v.truth().delayed, 2);
  v.landDelayed();
  assert.equal(openAt(v), 2);
  await e.reconcile();
  assert.equal(openAt(v), 0);
  assert.deepEqual(
    e.orders().map((o) => [o.key, o.status]),
    [
      ["A", "cancelled"],
      ["B", "cancelled"],
    ],
  );
  await assertMatchesVenue(e, [v]);
});

// ── EX-15 ────────────────────────────────────────────────────────────────

void test("EX-15: a negative free position or free cash is an unused venue with its reason, not an exception", () => {
  const short: RouterVenueInput = {
    ...quoteIn({ bids: lv([400_000, 100]) }),
    freePositionContracts: -5n,
  };
  const other: RouterVenueInput = {
    ...quoteIn({ venueId: "sim-b", bids: lv([390_000, 100]) }),
    freePositionContracts: 30n,
  };
  const d = route(
    req({
      side: "sell",
      limitPriceMicro: 300_000n,
      venues: [short, other],
      exposure: account(1_000_000, [held({ venue: "kalshi", contracts: 30 })]),
    }),
  );
  assert.ok(d.kind === "route");
  assert.deepEqual(
    d.legs.map((l) => [l.venueId, l.qty]),
    [["sim-b", 30n]],
  );
  assert.ok(d.reasons.some((x) => x.venueId === "sim-a" && x.code === "invalid_capital"));
  assert.equal(code(req({ venues: [{ ...quoteIn(), freeCashMicro: -1n }] })), "no_usable_venue");
  assert.equal(code(req({ qty: wrong(50) })), "invalid_request");
});

// ── EX-16 ────────────────────────────────────────────────────────────────

void test("EX-16: with a maker fee the simulated venue reserves the fee and never goes cash-negative", async () => {
  const clock = manualClock();
  const make = (cash: bigint): ReturnType<typeof createSimulatedVenue> =>
    createSimulatedVenue({
      venueId: "m",
      clock,
      feeParams: { ...sportsFees(), takerOnly: false, makerRate: 0.05 },
      feeScheduleRef: "test",
      settlementMs: 1,
      quoteTtlMs: 1,
      startingCashMicro: cash,
    });
  const rest = (id: string): Parameters<VenueExecutionAdapter["submitOrder"]>[0] => ({
    clientOrderId: id,
    contractId: C,
    side: "buy",
    qty: 100n,
    limitPriceMicro: 400_000n,
    tif: "GTC",
  });
  // Each order needs $40 + a $1.20 maker fee. $81 covers one, not two.
  const v = make(81n * USD);
  v.setBook(C, [], lv([900_000, 1_000]));
  const a = await v.submitOrder(rest("1"));
  const b = await v.submitOrder(rest("2"));
  assert.ok(a.ok && b.ok);
  assert.deepEqual(
    [a.value.order.status, b.value.order.status, b.value.order.rejectReason],
    ["open", "rejected", "insufficient_funds"],
  );
  const bal = await v.getBalances();
  assert.ok(bal.ok);
  assert.equal(bal.value.reservedCashMicro, 41_200_000n);
  v.setBook(C, [], lv([300_000, 1_000]));
  assert.equal(v.truth().cashMicro, 81n * USD - 41_200_000n);
  // Three orders on $123: the third is refused, and cash stays above zero when the others fill.
  const w = make(123n * USD);
  w.setBook(C, [], lv([900_000, 1_000]));
  const statuses: string[] = [];
  for (const id of ["1", "2", "3"]) {
    const r = await w.submitOrder(rest(id));
    assert.ok(r.ok);
    statuses.push(r.value.order.status);
  }
  assert.deepEqual(statuses, ["open", "open", "rejected"]);
  w.setBook(C, [], lv([300_000, 1_000]));
  assert.ok(w.truth().cashMicro >= 0n);
});

// ── EX-17 ────────────────────────────────────────────────────────────────

/** A log that fails once on the first event a test picks. */
function failingLog(fails: (e: ExecEvent) => boolean): ExecLogStore {
  let failed = false;
  return faultyLog(memoryLog(), {
    before: (e) => {
      if (!failed && fails(e)) {
        failed = true;
        throw new Error("the log could not be written");
      }
    },
  });
}

void test("EX-17: an error on one order does not stop the emergency stop from cancelling the others", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const log = failingLog((x) => x.type === "cancel_requested" && x.key === "k1");
  const e = await executor(clock, [v], log);
  for (const k of ["k1", "k2", "k3"]) await e.submit(intent(k, REST));
  assert.equal(openAt(v), 3);
  const stop = await e.emergencyStop("halt");
  // k1's own cancel failed; it is reported, the others are closed, and the venue sweep still closed k1.
  assert.deepEqual([stop.closed, stop.unconfirmed], [["k2", "k3"], ["k1"]]);
  assert.equal(openAt(v), 0);
  const again = await e.emergencyStop("halt");
  assert.deepEqual([again.closed, again.unconfirmed], [["k1"], []]);
});

void test("EX-17: a stop that cannot be written still takes effect, and says so", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(
    clock,
    [v],
    failingLog((x) => x.type === "stop"),
  );
  await e.submit(intent("k1", REST));
  const stop = await e.emergencyStop("halt");
  assert.deepEqual([stop.closed, stop.unconfirmed], [["k1"], ["log:stop_not_recorded"]]);
  assert.equal(e.stopped, true);
  assert.equal(reason(await e.submit(intent("k2"))), "emergency_stop");
  assert.equal(openAt(v), 0);
});

// ── EX-18 ────────────────────────────────────────────────────────────────

void test("EX-18: an order that will never be sent is not reported as accepted", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), { maxAttempts: 1 });
  v.inject({ op: "submit", kind: "outage" });
  const first = await e.submit(intent("A"));
  // Not placed yet, but it can still be sent by calling again: accepted.
  assert.ok(first.accepted);
  clock.advance(5_000);
  const expired = await e.submit(intent("A"));
  assert.deepEqual(
    [expired.accepted, reason(expired), expired.accepted ? null : expired.order?.status],
    [false, "abandoned:expired", "not_placed"],
  );
  assert.equal(v.truth().orders.length, 0);
});

// ── EX-19 ────────────────────────────────────────────────────────────────

void test("EX-19: after a restart with a stop in the log, an order that was never sent is abandoned, not left pending", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e1 = await executor(clock, [v]);
  const log: ExecEvent[] = [
    ...(await e1.log.readAll()),
    { type: "intent", key: "A", intent: intent("A"), at: T0 },
    { type: "intent", key: "B", intent: intent("B"), at: T0 },
    { type: "stop", reason: "halt", at: T0 },
  ];
  const byStop = await executor(clock, [v], memoryLog(log));
  assert.deepEqual([byStop.order("A")?.status, byStop.order("A")?.abandoned], ["pending", null]);
  await byStop.emergencyStop("halt");
  assert.deepEqual(
    byStop.orders().map((o) => [o.status, o.abandoned]),
    [
      ["pending", "emergency_stop"],
      ["pending", "emergency_stop"],
    ],
  );
  const byReconcile = await executor(clock, [v], memoryLog(log));
  await byReconcile.reconcile();
  assert.deepEqual(
    byReconcile.orders().map((o) => [o.status, o.abandoned]),
    [
      ["pending", "emergency_stop"],
      ["pending", "emergency_stop"],
    ],
  );
  assert.equal(reason(await byReconcile.submit(intent("A"))), "abandoned:emergency_stop");
  assert.equal(v.truth().orders.length, 0);
});

// ── EX-20 ────────────────────────────────────────────────────────────────

void test("EX-20: settings are checked on construction: no zero attempts, no limit that is not a number", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const base: ExecutorDeps = {
    clock,
    log: memoryLog(),
    venues: [v],
    venueAllowlist: ["sim-a"],
    limits: LIMITS,
    maxAttempts: 3,
    landingWindowMs: WINDOW,
  };
  const refused = async (over: Partial<ExecutorDeps>): Promise<void> => {
    await assert.rejects(Executor.open({ ...base, ...over }), /executor settings/);
  };
  for (const n of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) refused({ maxAttempts: n });
  for (const n of [Number.NaN, -1, 2.5, Number.POSITIVE_INFINITY])
    await refused({ limits: { ...LIMITS, maxOpenOrders: n } });
  await refused({ limits: { ...LIMITS, maxPositionContracts: -1n } });
  await refused({ limits: { ...LIMITS, maxOrderNotionalMicro: wrong(500) } });
  await refused({ limits: { ...LIMITS, maxOpenNotionalMicro: wrong(undefined) } });
  assert.ok(await Executor.open(base));
});

void test("EX-20: the limits in force are the ones given at construction; changing the caller's object later changes nothing", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const limits = { ...LIMITS, maxOpenOrders: 1 };
  const e = await executor(clock, [v], memoryLog(), { limits });
  await e.submit(intent("A", REST));
  limits.maxOpenOrders = 100;
  assert.equal(reason(await e.submit(intent("B", REST))), "limit:max_open_orders");
});

// ── EX-21 ────────────────────────────────────────────────────────────────

void test("EX-21: the feed position never moves backwards, in the log's fold or under concurrent pulls", async () => {
  const s = fold([
    { type: "baseline", venueId: "sim-a", cashMicro: 0n, positions: {}, cursor: 5, at: T0 },
    { type: "cursor", venueId: "sim-a", seq: 9, at: T0 },
    { type: "cursor", venueId: "sim-a", seq: 3, at: T0 },
  ]);
  assert.equal(s.cursors.get("sim-a"), 9);
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  for (const k of ["k1", "k2", "k3"]) await e.submit(intent(k, { qty: 2n }));
  const release = v.holdNext("listEvents");
  const pulls = [e.reconcile(), e.cancel("k1"), e.submit(intent("k4", { qty: 2n })), e.reconcile()];
  await tick();
  release();
  await Promise.all(pulls);
  const seqs = (await e.log.readAll()).flatMap((x) => (x.type === "cursor" ? [x.seq] : []));
  assert.deepEqual(
    seqs,
    [...seqs].sort((a, b) => a - b),
  );
  assert.equal(new Set(seqs).size, seqs.length);
  assert.equal((await e.log.readAll()).filter((x) => x.type === "fill").length, 4);
  await assertMatchesVenue(e, [v]);
});

// ── EX-22 ────────────────────────────────────────────────────────────────

void test("EX-22: the venue keeps its own levels and refuses a malformed fault or level", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const asks = [{ priceMicro: 420_000n, qty: 100n }];
  v.setBook(C, [], asks);
  // Rewriting the caller's level, or a level handed out in a quote, does not move the book.
  Object.assign(asks[0] ?? {}, { qty: 1_000_000n, priceMicro: 1n });
  const q = await v.getQuote(C);
  assert.ok(q.ok);
  assert.deepEqual(q.value.asks, [{ priceMicro: 420_000n, qty: 100n }]);
  assert.throws(() => {
    Object.assign(q.value.asks[0] ?? {}, { qty: 1n });
  }, TypeError);
  const again = await v.getQuote(C);
  assert.ok(again.ok);
  assert.deepEqual(again.value.asks, [{ priceMicro: 420_000n, qty: 100n }]);
  // A negative partial-fill quantity used to add depth to the book.
  const bad: unknown[] = [
    { op: "submit", kind: "partial_fill", maxQty: -5n },
    { op: "cancel", kind: "late_fill", qty: -1n },
    { op: "quote", kind: "stale_quote", ageMs: Number.NaN },
    { op: "submit", kind: "delayed_apply", afterCalls: 0 },
    { op: "cancel", kind: "partial_fill", maxQty: 1n },
    { op: "submit", kind: "timeout" },
    { op: "submit", kind: "surprise" },
    { op: "transfer", kind: "outage" },
  ];
  for (const f of bad)
    assert.throws(() => {
      v.inject(wrong(f));
    }, /inject:/);
  assert.throws(() => {
    v.setBook(C, [], lv([420_000, -1]));
  }, /setBook:/);
  assert.throws(() => {
    v.setBook(C, [], lv([1_000_000, 1]));
  }, /setBook:/);
  const r = await v.submitOrder({
    clientOrderId: "k",
    contractId: C,
    side: "buy",
    qty: 150n,
    limitPriceMicro: 450_000n,
    tif: "IOC",
  });
  assert.ok(r.ok);
  assert.equal(r.value.order.filledQty, 100n);
  // A fill handed out by the venue cannot be rewritten either.
  assert.ok(v.truth().fills.every((f) => Object.isFrozen(f)));
});

// ── second round (independent verification) ──────────────────────────────

void test("EX-1 residual: an intent that answers differently on a second read, or coerces later, cannot get past the checks", async () => {
  const clock = manualClock();
  const v = venue(clock, { cash: 100_000n * USD });
  v.setBook(C, lv([400_000, 100]), lv([420_000, 100_000]));
  const e = await executor(clock, [v], memoryLog(), {
    limits: { ...LIMITS, maxPositionContracts: 10n },
  });
  // Looks like 1n to `typeof` nowhere, but coerces to 200n in every comparison and sum.
  const coercing = { [Symbol.toPrimitive]: (): bigint => 200n };
  const base = intent("P");
  // A proxy: the first read of each number is honest, every later read is the coercing object.
  const reads = new Map<string, number>();
  const proxy = new Proxy(base, {
    get(target, prop, receiver): unknown {
      if (prop !== "qty" && prop !== "limitPriceMicro") return Reflect.get(target, prop, receiver);
      const n = (reads.get(prop) ?? 0) + 1;
      reads.set(prop, n);
      if (n === 1) return prop === "qty" ? 1n : 420_000n;
      return prop === "qty" ? coercing : { [Symbol.toPrimitive]: (): bigint => 990_000n };
    },
  });
  const out = await e.submit(proxy);
  assert.ok(out.accepted);
  assert.deepEqual([reads.get("qty"), reads.get("limitPriceMicro")], [1, 1]);
  assert.deepEqual([out.order.intent.qty, out.order.intent.limitPriceMicro], [1n, 420_000n]);
  // An accessor that changes its answer, and a value that is an object from the start.
  let asked = 0;
  const accessor = {
    ...intent("Q"),
    get qty(): bigint {
      asked += 1;
      return asked === 1 ? 2n : wrong(coercing);
    },
  };
  const second = await e.submit(accessor);
  assert.ok(second.accepted);
  assert.deepEqual([asked, second.order.intent.qty], [1, 2n]);
  assert.equal(reason(await e.submit(intent("R", { qty: wrong(coercing) }))), "invalid_order");
  assert.equal(
    reason(await e.submit(intent("S", { limitPriceMicro: wrong(coercing) }))),
    "invalid_order",
  );
  const throwing = Object.defineProperty({ ...intent("T") }, "qty", {
    get: (): never => {
      throw new Error("no");
    },
  });
  assert.equal(reason(await e.submit(throwing)), "invalid_order");
  // Only checked primitives were stored and sent: 3 contracts held against a limit of 10.
  for (const x of await e.log.readAll())
    if (x.type === "intent")
      assert.deepEqual(
        [typeof x.intent.qty, typeof x.intent.limitPriceMicro, typeof x.intent.validUntil],
        ["bigint", "bigint", "number"],
      );
  assert.deepEqual(
    v.truth().orders.map((o) => [o.clientOrderId, o.qty, o.limitPriceMicro]),
    [
      ["P", 1n, 420_000n],
      ["Q", 2n, 450_000n],
    ],
  );
  assert.deepEqual(v.truth().positions, { [C]: 3n });
  // A flag that is not exactly true is never stored as something that could read as true later.
  const flagged = await e.submit(intent("U", { userEligible: wrong({ valueOf: () => true }) }));
  assert.equal(reason(flagged), "user_not_eligible");
});

void test("EX-1 residual: a seed event changed after the log is built changes neither the log nor the order, and a log with an invalid intent is refused", async () => {
  const clock = manualClock();
  const v = venue(clock, { cash: 100_000n * USD });
  v.setBook(C, lv([400_000, 100]), lv([420_000, 100_000]));
  const first = await executor(clock, [v]);
  const mutable = { ...intent("A", { validUntil: T0 + 60_000 }) };
  const seedEvent = { type: "intent" as const, key: "A", intent: mutable, at: T0 };
  const seed: ExecEvent[] = [...(await first.log.readAll()), seedEvent];
  const log = memoryLog(seed);
  const e = await executor(clock, [v], log);
  // The writer of the seed keeps its references and rewrites them: 5,000 contracts, far above every limit.
  Object.assign(mutable, { qty: 5_000n, limitPriceMicro: 990_000n });
  Object.assign(seedEvent, { key: "B" });
  const logged = (await log.readAll()).find((x) => x.type === "intent");
  assert.ok(logged?.type === "intent");
  assert.deepEqual(
    [logged.key, logged.intent.qty, logged.intent.limitPriceMicro],
    ["A", 10n, 450_000n],
  );
  assert.ok(Object.isFrozen(logged) && Object.isFrozen(logged.intent));
  assert.equal(e.order("A")?.intent.qty, 10n);
  assert.equal(reason(await e.submit(intent("A", { validUntil: T0 + 60_000 }))), "accepted");
  assert.deepEqual(
    v.truth().orders.map((o) => o.qty),
    [10n],
  );
  // A store that hands out events it can still change: the state holds its own checked copy.
  const live = { ...intent("L", { validUntil: T0 + 60_000 }) };
  const events: ExecEvent[] = [
    ...(await first.log.readAll()),
    { type: "intent", key: "L", intent: live, at: T0 },
  ];
  const leaky: ExecLogStore = {
    ...memoryLog(),
    append: (x) => {
      events.push(x);
      return Promise.resolve();
    },
    wrote: () => Promise.resolve(false),
    readAll: () => Promise.resolve(events),
  };
  const e2 = await executor(clock, [v], leaky);
  Object.assign(live, { qty: 5_000n });
  assert.equal(e2.order("L")?.intent.qty, 10n);
  assert.equal(reason(await e2.submit(intent("L", { validUntil: T0 + 60_000 }))), "accepted");
  assert.equal(v.truth().orders.find((o) => o.clientOrderId === "L")?.qty, 10n);
  // An invalid intent in a log is refused outright, by the store and by the fold.
  const bad: ExecEvent[] = [
    { type: "intent", key: "X", intent: intent("X", { qty: wrong(5) }), at: T0 },
    { type: "intent", key: "X", intent: intent("Y"), at: T0 },
    { type: "intent", key: "X", intent: wrong(null), at: T0 },
  ];
  for (const x of bad) {
    assert.throws(() => memoryLog([x]), /invalid intent/);
    assert.throws(() => fold([x]), /invalid intent/);
    await assert.rejects(memoryLog().append(x, 0, {}), /invalid intent/);
    const deps: ExecutorDeps = {
      clock,
      log: { ...memoryLog(), readAll: () => Promise.resolve([x]) },
      venues: [v],
      venueAllowlist: ["sim-a"],
      limits: LIMITS,
      maxAttempts: 1,
      landingWindowMs: WINDOW,
    };
    await assert.rejects(() => Executor.open(deps), /invalid intent/);
  }
});

void test("EX-6 residual: the stop reason is stored as text; an object passed as the reason cannot be used to change the state", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  const given = { toString: (): string => "halt" };
  const report = await e.emergencyStop(wrong(given));
  given.toString = (): string => "resumed";
  assert.equal(report.reason, "halt");
  assert.deepEqual(e.state().stopped, { reason: "halt", at: T0 });
  const logged = (await e.log.readAll()).find((x) => x.type === "stop");
  assert.ok(logged?.type === "stop");
  assert.equal(logged.reason, "halt");
  assert.deepEqual(e.state(), fold(await e.log.readAll()));
});

void test("EX-15 residual: a missing quote, a book that is not a list, a level that is null and fee rules that give no number are no-trades or unused venues, never exceptions", () => {
  const good = quoteIn({ venueId: "sim-b", asks: lv([430_000, 100]) });
  const nanFees = quoteIn({ feeParams: { ...sportsFees(), takerRate: Number.NaN } });
  const cases: [string, unknown][] = [
    ["null quote", { quote: null, freeCashMicro: 1n, freePositionContracts: 0n }],
    ["null input", null],
    ["asks not a list", quoteIn({ asks: wrong("none") })],
    ["bids missing", { ...quoteIn(), quote: { ...quoteIn().quote, bids: undefined } }],
    ["NaN fee rate", nanFees],
    ["null level", quoteIn({ asks: wrong([null, { priceMicro: 420_000n, qty: 100n }]) })],
  ];
  for (const [name, input] of cases) {
    // Alone: a no-trade. Beside a good venue: the good venue is still routed to.
    const alone = route(req({ venues: wrong([input]) }));
    if (name !== "null level") assert.equal(alone.kind, "no_trade", name);
    const beside = route(req({ venues: wrong([input, good]) }));
    assert.equal(beside.kind, "route", name);
  }
  const d = route(req({ venues: [nanFees, good] }));
  assert.ok(d.kind === "route");
  assert.deepEqual(
    d.legs.map((l) => l.venueId),
    ["sim-b"],
  );
  assert.ok(d.reasons.some((x) => x.venueId === "sim-a" && x.code === "fee_rules_invalid"));
  for (const r of [null, undefined, 5, {}, { ...req(), venues: null }, { ...req(), user: null }]) {
    const out = route(wrong(r));
    assert.deepEqual(
      [out.kind, out.kind === "no_trade" ? out.code : ""],
      ["no_trade", "invalid_request"],
    );
  }
});

void test("liveness: an order whose send timed out and never landed is reported by every reconcile and by the stop, and nothing releases it", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v], memoryLog(), {
    limits: { ...LIMITS, maxOpenOrders: 1 },
  });
  v.inject({ op: "submit", kind: "timeout", applied: false });
  const out = await e.submit(intent("A", REST));
  assert.equal(reason(out), "abandoned:unknown_fate_without_unique_client_ids");
  for (let pass = 0; pass < 3; pass++) {
    const [r] = await e.reconcile();
    assert.deepEqual(
      [r.complete, r.balanced, r.discrepancies.map((d) => [d.code, d.key])],
      [true, true, [["may_still_land", "A"]]],
    );
    assert.equal(e.order("A")?.mayStillLand, true);
    // It still holds the only open-order slot: there is no release in this module.
    assert.equal(reason(await e.submit(intent(`B${String(pass)}`, REST))), "limit:max_open_orders");
  }
  await e.cancel("A");
  assert.equal(e.order("A")?.mayStillLand, true);
  const stop = await e.emergencyStop("halt");
  assert.deepEqual([stop.closed, stop.unconfirmed, stop.mayStillLand], [[], [], ["A"]]);
  const [after] = await e.reconcile();
  assert.deepEqual(
    after.discrepancies.map((d) => [d.code, d.key]),
    [["may_still_land", "A"]],
  );
  assert.equal(v.truth().orders.length, 0);
});
