import { test } from "node:test";
import assert from "node:assert/strict";
import { Executor } from "./executor.ts";
import { memoryLog } from "./order-log.ts";
import { gatherVenueInputs, intentsFor } from "./plan.ts";
import {
  account,
  ASKED,
  assertMatchesVenue,
  C,
  EQUIVALENT,
  executor,
  intent,
  LIMITS,
  lv,
  manualClock,
  START_CASH,
  T0,
  tick,
  routeNow as route,
  USD,
  venue,
  WINDOW,
} from "./test-kit.ts";
import type { VenueExecutionAdapter } from "./types.ts";

const clean = async (e: Executor): Promise<void> => {
  for (const r of await e.reconcile()) {
    assert.equal(r.complete, true, JSON.stringify(r.discrepancies));
    assert.equal(r.balanced, true, JSON.stringify(r.discrepancies));
    assert.deepEqual(r.discrepancies, []);
  }
};

void test("simulation only: an adapter not made by createSimulatedVenue is refused at construction", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const lookalike: VenueExecutionAdapter = {
    mode: "simulation",
    venueId: "live-looking",
    uniqueClientOrderIds: true,
    feeParams: v.feeParams,
    getQuote: (id) => v.getQuote(id),
    submitOrder: (r) => v.submitOrder(r),
    withdrawOrder: (k) => v.withdrawOrder(k),
    findOrders: (k) => v.findOrders(k),
    listOpenOrders: () => v.listOpenOrders(),
    listEvents: (n) => v.listEvents(n),
    getBalances: () => v.getBalances(),
  };
  const deps = {
    clock,
    log: memoryLog(),
    venueAllowlist: [],
    limits: LIMITS,
    maxAttempts: 3,
    landingWindowMs: WINDOW,
  };
  await assert.rejects(
    () => Executor.open({ ...deps, venues: [lookalike] }),
    /not a simulated venue/,
  );
});

void test("a filled order: fills come from the venue's feed and cash and position tie out exactly", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.filledQty, out.order.attempts], ["filled", 10n, 1]);
  // 10 × 0.42 = 4.20; fee 10 × 0.05 × 0.42 × 0.58 = 0.1218
  assert.deepEqual(e.expectedBalances("sim-a"), {
    cashMicro: START_CASH - 4_200_000n - 121_800n,
    positions: { [C]: 10n },
  });
  await clean(e);
  await assertMatchesVenue(e, [v]);
});

void test("submit → timeout (order was accepted) → retry with the same key → exactly one order", async () => {
  const v = venue(manualClock(), { uniqueClientOrderIds: false });
  const e = await executor(manualClock(), [v]);
  v.inject({ op: "submit", kind: "timeout", applied: true });
  const first = await e.submit(intent("k1"));
  assert.ok(first.accepted);
  assert.equal(first.order.status, "filled");
  const again = await e.submit(intent("k1"));
  assert.ok(again.accepted);
  assert.equal(v.truth().orders.length, 1);
  assert.equal(again.order.attempts, 1);
  await clean(e);
  await assertMatchesVenue(e, [v]);
});

// Changed for EX-14: this test used a venue without unique client order ids. A re-send after
// "absent" is now made only on a venue that has them (the default); the other case is tested below.
void test("submit → timeout (order was lost) → the venue is asked, holds nothing, and the same key is sent once more", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  v.inject({ op: "submit", kind: "timeout", applied: false });
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.attempts], ["filled", 2]);
  assert.equal(v.truth().orders.length, 1);
  assert.deepEqual(
    (await e.log.readAll()).flatMap((x) => ("key" in x && x.key === "k1" ? [x.type] : [])),
    ["intent", "attempt", "timed_out", "absent", "attempt", "acked", "venue_state", "fill"],
  );
  await clean(e);
});

void test("timeout and the venue cannot be asked: the order stays unknown and nothing is re-sent until it can be", async () => {
  const v = venue(manualClock(), { uniqueClientOrderIds: false });
  const e = await executor(manualClock(), [v]);
  v.inject(
    { op: "submit", kind: "timeout", applied: true },
    { op: "findOrders", kind: "outage" },
    { op: "findOrders", kind: "timeout", applied: false },
  );
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.attempts], ["unknown", 1]);
  assert.equal(v.truth().orders.length, 1);
  const again = await e.submit(intent("k1"));
  assert.ok(again.accepted);
  assert.deepEqual([again.order.status, again.order.attempts], ["filled", 1]);
  assert.equal(v.truth().orders.length, 1);
  await clean(e);
  await assertMatchesVenue(e, [v]);
});

void test("outages: the same key is retried up to the attempt bound, then left not placed; a later call places it once", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  v.inject(
    { op: "submit", kind: "outage" },
    { op: "submit", kind: "outage" },
    { op: "submit", kind: "outage" },
  );
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.attempts], ["not_placed", 3]);
  assert.equal(v.truth().orders.length, 0);
  const again = await e.submit(intent("k1"));
  assert.ok(again.accepted);
  assert.deepEqual([again.order.status, again.order.attempts], ["filled", 4]);
  assert.equal(v.truth().orders.length, 1);
  await clean(e);
});

void test("submit → timeout → process restart from the log → reconcile finds the order and corrects the state", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const log = memoryLog();
  const e1 = await executor(clock, [v], log);
  v.inject(
    { op: "submit", kind: "timeout", applied: true },
    { op: "findOrders", kind: "outage" },
    { op: "findOrders", kind: "outage" },
    { op: "listEvents", kind: "outage" },
  );
  await e1.submit(intent("k1"));
  assert.equal(e1.order("k1")?.status, "unknown");
  // The process dies. A new one has only the log.
  const e2 = await executor(clock, [v], memoryLog(await log.readAll()));
  assert.deepEqual([e2.order("k1")?.status, e2.order("k1")?.filledQty], ["unknown", 0n]);
  const [r] = await e2.reconcile();
  assert.ok(r);
  assert.deepEqual([r.corrected, r.newFills, r.balanced, r.discrepancies], [["k1"], 1, true, []]);
  assert.deepEqual([e2.order("k1")?.status, e2.order("k1")?.filledQty], ["filled", 10n]);
  assert.equal(v.truth().orders.length, 1);
  await assertMatchesVenue(e2, [v]);
});

void test("a crash between sending and hearing back: an attempt with no recorded outcome is unknown, and reconcile resolves it", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const log = memoryLog();
  const e1 = await executor(clock, [v], log);
  await e1.submit(intent("k1", { tif: "GTC", limitPriceMicro: 410_000n }));
  const events = await log.readAll();
  const cut = events.findIndex((x) => x.type === "attempt");
  const e2 = await executor(clock, [v], memoryLog(events.slice(0, cut + 1)));
  assert.equal(e2.order("k1")?.status, "unknown");
  // Asking again with the same key does not place a second order either.
  const again = await e2.submit(intent("k1", { tif: "GTC", limitPriceMicro: 410_000n }));
  assert.ok(again.accepted);
  assert.equal(again.order.status, "open");
  assert.equal(v.truth().orders.length, 1);
  await clean(e2);
  await assertMatchesVenue(e2, [v]);
});

void test("a key cannot be reused for a different order, and two concurrent calls with one key place one order", async () => {
  const v = venue(manualClock(), { uniqueClientOrderIds: false });
  const e = await executor(manualClock(), [v]);
  const [a, b] = await Promise.all([e.submit(intent("k1")), e.submit(intent("k1"))]);
  assert.ok(a.accepted && b.accepted);
  assert.equal(v.truth().orders.length, 1);
  const other = await e.submit(intent("k1", { qty: 11n }));
  assert.deepEqual(other, {
    accepted: false,
    key: "k1",
    reason: "key_reused_for_a_different_order",
  });
  assert.equal(v.truth().orders.length, 1);
});

void test("partial fill is explicit: an IOC order filled in part ends cancelled with its filled quantity", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  v.inject({ op: "submit", kind: "partial_fill", maxQty: 4n });
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.deepEqual(
    [out.order.status, out.order.filledQty, out.order.intent.qty],
    ["cancelled", 4n, 10n],
  );
  await clean(e);
  await assertMatchesVenue(e, [v]);
});

void test("a rejected order is terminal: it is not retried and holds nothing", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  v.inject({ op: "submit", kind: "reject", reason: "venue_says_no" });
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.deepEqual([out.order.status, out.order.rejectReason], ["rejected", "venue_says_no"]);
  await e.submit(intent("k1"));
  assert.equal(v.truth().orders.length, 1);
  await clean(e);
});

void test("cancellation, and a late fill after the cancel request: reconcile corrects quantity and balances", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  await e.submit(intent("k1", { tif: "GTC", limitPriceMicro: 410_000n, qty: 50n }));
  assert.equal(e.order("k1")?.status, "open");
  v.inject({ op: "cancel", kind: "late_fill", qty: 20n }, { op: "listEvents", kind: "outage" });
  const after = await e.cancel("k1");
  // The venue's cancel answer did not show the fill, and the feed was down. Changed with the
  // EX-2 fix: the cancel now reads the order back, so the venue's own count (20) is already known
  // while the recorded fills (0) wait for the feed; it used to be 0 here.
  assert.deepEqual(
    [after?.status, after?.filledQty, after?.venueFilledQty, after?.confirmed],
    ["cancelled", 0n, 20n, true],
  );
  const [r] = await e.reconcile();
  assert.ok(r);
  assert.deepEqual([r.newFills, r.balanced, r.discrepancies], [1, true, []]);
  assert.deepEqual(
    [e.order("k1")?.status, e.order("k1")?.filledQty, e.order("k1")?.venueFilledQty],
    ["cancelled", 20n, 20n],
  );
  assert.equal(e.expectedBalances("sim-a")?.positions[C], 20n);
  await assertMatchesVenue(e, [v]);
});

void test("a cancel that times out is owed: reconcile sends it again until the venue confirms", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  await e.submit(intent("k1", { tif: "GTC", limitPriceMicro: 410_000n }));
  v.inject({ op: "cancel", kind: "timeout", applied: false });
  const after = await e.cancel("k1");
  assert.deepEqual([after?.status, after?.cancelRequested], ["open", true]);
  await e.reconcile();
  assert.equal(e.order("k1")?.status, "cancelled");
  assert.equal(v.truth().orders[0]?.status, "cancelled");
  await clean(e);
});

void test("duplicate acknowledgements and repeated fill reports are applied once", async () => {
  const v = venue(manualClock());
  const e = await executor(manualClock(), [v]);
  v.inject({ op: "submit", kind: "duplicate_ack" });
  const out = await e.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.equal(out.order.filledQty, 10n);
  assert.equal((await e.log.readAll()).filter((x) => x.type === "fill").length, 1);
  assert.equal((await e.log.readAll()).filter((x) => x.type === "acked").length, 1);
  await clean(e);
  await assertMatchesVenue(e, [v]);
});

void test("limit violations never reach a venue: order size, open orders, open notional, position", async () => {
  const v = venue(manualClock(), { cash: 100_000n * USD });
  v.setBook(C, lv([400_000, 100]), lv([420_000, 100_000]));
  const e = await executor(manualClock(), [v], memoryLog(), {
    limits: {
      maxOrderNotionalMicro: 100n * USD,
      maxOpenOrders: 2,
      maxOpenNotionalMicro: 150n * USD,
      maxPositionContracts: 600n,
    },
  });
  const refused = async (key: string, over: Parameters<typeof intent>[1]): Promise<string> => {
    const out = await e.submit(intent(key, over));
    return out.accepted ? "accepted" : out.reason;
  };
  assert.equal(await refused("big", { qty: 300n }), "limit:max_order_notional");
  const rest = { tif: "GTC" as const, limitPriceMicro: 400_000n };
  assert.equal(await refused("r1", { ...rest, qty: 200n }), "accepted");
  assert.equal(await refused("r2", { ...rest, qty: 200n }), "limit:max_open_notional");
  assert.equal(await refused("r3", { ...rest, qty: 100n }), "accepted");
  assert.equal(await refused("r4", { ...rest, qty: 1n }), "limit:max_open_orders");
  await e.cancel("r1");
  await e.cancel("r3");
  assert.equal(await refused("f1", { qty: 200n }), "accepted");
  assert.equal(await refused("f2", { qty: 200n }), "accepted");
  assert.equal(await refused("f3", { qty: 200n }), "accepted");
  assert.equal(await refused("f4", { qty: 1n }), "limit:max_position");
  assert.deepEqual(
    v
      .truth()
      .orders.map((o) => o.clientOrderId)
      .sort(),
    ["f1", "f2", "f3", "r1", "r3"],
  );
  assert.equal(e.blocked().length, 4);
  await clean(e);
});

void test("refused before sending: expired, eligibility unknown or false, venue off the allowlist, no baseline", async () => {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  const e = await executor(clock, [a, b], memoryLog(), { venueAllowlist: ["sim-a"] });
  const reason = async (over: Parameters<typeof intent>[1]): Promise<string> => {
    const out = await e.submit(intent("k", over));
    return out.accepted ? "accepted" : out.reason;
  };
  assert.equal(await reason({ validUntil: T0 }), "expired");
  assert.equal(await reason({ userEligible: undefined }), "eligibility_unknown");
  assert.equal(await reason({ userEligible: null }), "eligibility_unknown");
  assert.equal(await reason({ userEligible: false }), "user_not_eligible");
  assert.equal(await reason({ venueId: "sim-b" }), "venue_not_on_allowlist");
  assert.equal(await reason({ limitPriceMicro: 0n }), "invalid_order");
  const fresh = await Executor.open({
    clock,
    log: memoryLog(),
    venues: [a],
    venueAllowlist: ["sim-a"],
    limits: LIMITS,
    maxAttempts: 3,
    landingWindowMs: WINDOW,
  });
  const out = await fresh.submit(intent("k"));
  assert.deepEqual(out.accepted ? null : out.reason, "no_baseline");
  assert.equal(a.truth().orders.length + b.truth().orders.length, 0);
});

void test("a quote that expires between routing and sending is not sent, even on a retry", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  v.inject({ op: "submit", kind: "outage" }, { op: "submit", kind: "outage" });
  const e1 = await executor(clock, [v], e.log, { maxAttempts: 2 });
  const out = await e1.submit(intent("k1"));
  assert.ok(out.accepted);
  assert.equal(out.order.status, "not_placed");
  clock.advance(5_000);
  // Changed for EX-18: an order that will never be sent is no longer reported as accepted.
  const late = await e1.submit(intent("k1"));
  assert.ok(!late.accepted);
  assert.equal(late.reason, "abandoned:expired");
  assert.deepEqual([late.order?.status, late.order?.abandoned], ["not_placed", "expired"]);
  assert.equal(v.truth().orders.length, 0);
});

void test("emergency stop: open orders are cancelled, new submissions are refused, and the stop survives a restart", async () => {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  const log = memoryLog();
  const e = await executor(clock, [a, b], log);
  const rest = { tif: "GTC" as const, limitPriceMicro: 410_000n };
  await e.submit(intent("k1", rest));
  await e.submit(intent("k2", { ...rest, venueId: "sim-b" }));
  await e.submit(intent("k3"));
  const report = await e.emergencyStop("operator");
  assert.deepEqual([report.closed, report.unconfirmed], [["k1", "k2"], []]);
  assert.deepEqual([...a.truth().orders, ...b.truth().orders].map((o) => o.status).sort(), [
    "cancelled",
    "cancelled",
    "filled",
  ]);
  const out = await e.submit(intent("k4"));
  assert.deepEqual(out.accepted ? null : out.reason, "emergency_stop");
  const restarted = await executor(clock, [a, b], memoryLog(await log.readAll()));
  assert.equal(restarted.stopped, true);
  const still = await restarted.submit(intent("k5"));
  assert.deepEqual(still.accepted ? null : still.reason, "emergency_stop");
  assert.equal(a.truth().orders.length, 2);
  await clean(restarted);
  await assertMatchesVenue(restarted, [a, b]);
});

void test("emergency stop mid-flight: an order still on its way to the venue ends cancelled, not resting", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  const release = v.holdNext("submit");
  const pending = e.submit(intent("k1", { tif: "GTC", limitPriceMicro: 410_000n }));
  await tick();
  assert.equal(e.order("k1")?.status, "unknown");
  const stopped = await e.emergencyStop("operator");
  assert.deepEqual(stopped.unconfirmed, []);
  release();
  const out = await pending;
  assert.ok(out.accepted);
  assert.equal(out.order.status, "cancelled");
  assert.deepEqual(
    v.truth().orders.map((o) => o.status),
    ["cancelled"],
  );
  await clean(e);
  await assertMatchesVenue(e, [v]);
});

void test("emergency stop during an outage: unconfirmed cancels are reported and finished by calling again; no retry is sent while stopped", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  await e.submit(intent("k1", { tif: "GTC", limitPriceMicro: 410_000n }));
  v.inject(
    { op: "submit", kind: "outage" },
    { op: "submit", kind: "outage" },
    { op: "submit", kind: "outage" },
  );
  await e.submit(intent("k2"));
  assert.equal(e.order("k2")?.status, "not_placed");
  // Asked twice: before the log is waited for, and again when what was asked is logged.
  v.inject({ op: "cancel", kind: "outage" }, { op: "cancel", kind: "outage" });
  const first = await e.emergencyStop("operator");
  assert.deepEqual([first.closed, first.unconfirmed], [[], ["k1"]]);
  // Changed for EX-18 and EX-19: the stop itself abandons the unplaced order, and a repeat is refused.
  assert.equal(e.order("k2")?.abandoned, "emergency_stop");
  const retry = await e.submit(intent("k2"));
  assert.ok(!retry.accepted);
  assert.equal(retry.reason, "abandoned:emergency_stop");
  assert.deepEqual([retry.order?.status, retry.order?.abandoned], ["not_placed", "emergency_stop"]);
  const second = await e.emergencyStop("operator");
  assert.deepEqual([second.closed, second.unconfirmed], [["k1"], []]);
  assert.deepEqual(
    v.truth().orders.map((o) => [o.clientOrderId, o.status]),
    [["k1", "cancelled"]],
  );
  await clean(e);
});

void test("reconcile reports what it cannot explain: an order and a fill at the venue with no local intent", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  await v.submitOrder({
    clientOrderId: "someone-else",
    contractId: C,
    side: "buy",
    qty: 30n,
    limitPriceMicro: 420_000n,
    tif: "GTC",
  });
  v.setBook(C, lv([400_000, 100]), lv([430_000, 100]));
  await v.submitOrder({
    clientOrderId: "resting",
    contractId: C,
    side: "buy",
    qty: 5n,
    limitPriceMicro: 410_000n,
    tif: "GTC",
  });
  const [r] = await e.reconcile();
  assert.ok(r);
  assert.deepEqual(r.discrepancies.map((d) => [d.code, d.key]).sort(), [
    ["orphan_fill", "someone-else"],
    ["orphan_venue_order", "resting"],
  ]);
  // Unexplained fills are still counted, so the balance check holds and names the cause.
  assert.equal(r.balanced, true);
});

void test("route, then execute: two independent legs; when one is rejected the exposure is the other leg's stated one", async () => {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  a.setBook(C, lv([400_000, 100]), lv([420_000, 60]));
  b.setBook(C, lv([400_000, 100]), lv([430_000, 60]));
  const e = await executor(clock, [a, b]);
  const { inputs, unavailable } = await gatherVenueInputs(
    [a, b],
    C,
    new Map([
      ["sim-a", ASKED],
      ["sim-b", EQUIVALENT],
    ]),
  );
  assert.deepEqual(unavailable, []);
  const d = route({
    user: { id: "u1", eligible: true },
    venueAllowlist: ["sim-a", "sim-b"],
    contractId: C,
    asked: ASKED,
    exposure: account(),
    side: "buy",
    qty: 100n,
    limitPriceMicro: 450_000n,
    now: clock.now(),
    venues: inputs,
    maxQuoteAgeMs: 1_000,
    maxSlippageMicro: null,
    maxSettlementMs: null,
    allowPartial: false,
    minFillQty: 0n,
    minSplitBenefitMicro: 0n,
  });
  assert.equal(d.kind, "route");
  const intents = intentsFor(d, "order-1", true);
  assert.deepEqual(
    intents.map((i) => [i.key, i.qty, i.limitPriceMicro]),
    [
      ["order-1:sim-a", 60n, 420_000n],
      ["order-1:sim-b", 40n, 430_000n],
    ],
  );
  b.inject({ op: "submit", kind: "reject", reason: "venue_says_no" });
  for (const i of intents) await e.submit(i);
  const legA = d.legs.at(0);
  assert.ok(legA);
  assert.equal(e.order("order-1:sim-a")?.filledQty, legA.ifOnlyThisLegFills.filledQty);
  assert.equal(e.order("order-1:sim-b")?.status, "rejected");
  assert.equal(
    START_CASH - (e.expectedBalances("sim-a")?.cashMicro ?? 0n),
    legA.ifOnlyThisLegFills.cashMicro,
  );
  await clean(e);
  await assertMatchesVenue(e, [a, b]);
});

void test("a venue that cannot be quoted is left out of the router's inputs, not guessed", async () => {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  a.inject({ op: "quote", kind: "outage" });
  b.inject({ op: "balances", kind: "timeout", applied: false });
  const { inputs, unavailable } = await gatherVenueInputs([a, b], C);
  assert.deepEqual(inputs, []);
  assert.deepEqual(unavailable, [
    { venueId: "sim-a", reason: "quote: outage" },
    { venueId: "sim-b", reason: "balances: timeout" },
  ]);
});
