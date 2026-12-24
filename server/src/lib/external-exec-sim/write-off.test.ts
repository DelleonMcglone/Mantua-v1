/** EX-L — an operator's write-off of a simulated order that nothing else can finish. */

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Executor, ExecutorDeps, WriteOffOutcome, WriteOffRequest } from "./executor.ts";
import {
  apply,
  fold,
  landedAfterWriteOff,
  maybeLive,
  memoryLog,
  type ExecEvent,
  type OrderIntent,
} from "./order-log.ts";
import type { SimulatedVenue } from "./sim-venue.ts";
import {
  assertMatchesVenue,
  C,
  executor,
  intent,
  LIMITS,
  lv,
  manualClock,
  T0,
  tick,
  venue,
  WINDOW,
  type ManualClock,
} from "./test-kit.ts";

const DAY = 86_400_000;
const LONG = { validUntil: T0 + 30 * DAY };
/** A buy that rests: nothing on the book sells that low. */
const REST = { ...LONG, tif: "GTC", limitPriceMicro: 300_000n } as const;
const WORDS = { reason: "the request was lost", operator: "ops@desk" };
const off = (e: Executor, key: string, over: Partial<WriteOffRequest> = {}) =>
  e.writeOff({ key, ...WORDS, ...over });
const why = (r: WriteOffOutcome): string =>
  r.done ? (r.repeated ? "repeated" : "done") : r.reason;
const sent = async (e: Executor, key: string, over: Partial<OrderIntent> = {}): Promise<string> => {
  const r = await e.submit(intent(key, { ...LONG, ...over }));
  return r.accepted ? "accepted" : r.reason;
};
const count = async (e: Executor, type: ExecEvent["type"]): Promise<number> =>
  (await e.log.readAll()).filter((x) => x.type === type).length;
const codes = async (e: Executor): Promise<string[]> =>
  (await e.reconcile()).flatMap((r) => r.discrepancies.map((d) => `${d.code}:${d.key ?? ""}`));

/** Room for one buy of ten, and one order, at a time. */
const ONE: Partial<ExecutorDeps> = {
  limits: { ...LIMITS, maxOpenOrders: 1, maxPositionContracts: 10n },
};

/** An executor with order A in doubt: its request timed out, and it lands only when told to. */
async function inDoubt(
  over: Partial<OrderIntent> = {},
  deps: Partial<ExecutorDeps> = ONE,
): Promise<{ e: Executor; v: SimulatedVenue; clock: ManualClock }> {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v], memoryLog(), deps);
  v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1_000 });
  await e.submit(intent("A", { ...REST, ...over }));
  assert.equal(e.order("A")?.mayStillLand, true);
  return { e, v, clock };
}

void test("a lost order is written off after two landing windows, not before, and only then gives its limits back", async () => {
  const { e, clock } = await inDoubt();
  assert.equal(await sent(e, "B"), "limit:max_open_orders");
  assert.equal(why(await off(e, "A")), "landing_window");
  clock.advance(2 * WINDOW);
  // Exactly two windows: it can still land at this moment.
  assert.equal(why(await off(e, "A")), "landing_window");
  assert.equal(await count(e, "written_off"), 0);
  clock.advance(1);
  const done = await off(e, "A");
  assert.ok(done.done && !done.repeated);
  assert.deepEqual(done.order.writtenOff, { ...WORDS, at: T0 + 2 * WINDOW + 1 });
  assert.deepEqual((await e.log.readAll()).at(-1), {
    type: "written_off",
    key: "A",
    ...WORDS,
    unreadQty: 0n,
    at: T0 + 2 * WINDOW + 1,
  });
  // It is no longer reported as an order that holds limits.
  assert.deepEqual(await codes(e), []);
  assert.equal(await sent(e, "B"), "accepted");
  assert.equal(await sent(e, "D", { qty: 1n }), "limit:max_position");
});

void test("a write-off without the words or the order is refused, and nothing is written", async () => {
  const { e, clock } = await inDoubt();
  clock.advance(DAY);
  const before = (await e.log.readAll()).length;
  const bad: unknown[] = ["", " ", "a\nb", "a\u0007", "a\u2028b", "\ud800", 5, null, undefined, {}];
  for (const x of [...bad, "x".repeat(501)])
    assert.equal(why(await off(e, "A", { reason: x as string })), "invalid_reason_or_operator");
  for (const x of [...bad, "x".repeat(101)])
    assert.equal(why(await off(e, "A", { operator: x as string })), "invalid_reason_or_operator");
  for (const key of ["", 5, null, undefined])
    assert.equal(why(await off(e, key as string)), "invalid_key");
  assert.equal(why(await e.writeOff(null as unknown as WriteOffRequest)), "invalid_key");
  for (const q of [-1n, 1, "1", null])
    assert.equal(why(await off(e, "A", { acceptUnreadQty: q as bigint })), "invalid_quantity");
  assert.equal(why(await off(e, "none")), "unknown_order");
  assert.equal(why(await off(e, "A", { acceptUnreadQty: 10n })), "unread_fills:0");
  assert.equal((await e.log.readAll()).length, before);
  // The longest words allowed are.
  const long = { reason: "r".repeat(500), operator: "o".repeat(100) };
  assert.equal(why(await off(e, "A", long)), "done");
});

void test("a second write-off changes nothing and releases nothing, also after a restart", async () => {
  const { e, v, clock } = await inDoubt();
  clock.advance(DAY);
  await off(e, "A");
  const [log, state] = [await e.log.readAll(), e.state()];
  assert.equal(why(await off(e, "A", { reason: "again", operator: "other" })), "repeated");
  assert.deepEqual([await e.log.readAll(), e.state()], [log, state]);
  const next = await executor(clock, [v], e.log, ONE);
  assert.equal(why(await off(next, "A")), "repeated");
  assert.deepEqual(next.order("A")?.writtenOff?.operator, WORDS.operator);
  assert.equal(await sent(next, "B"), "accepted");
  assert.equal(await sent(next, "D"), "limit:max_position");
  // A log that holds the event twice (it cannot be written so) still counts it once.
  const twice = log.flatMap((x): ExecEvent[] =>
    x.type === "written_off" ? [x, { ...x, operator: "b" }] : [x],
  );
  assert.deepEqual(fold(twice), fold(log));
});

void test("refused when the venue cannot say: it, or its fill feed, does not answer", async () => {
  for (const op of ["findOrders", "listEvents"] as const) {
    const { e, v, clock } = await inDoubt();
    clock.advance(DAY);
    v.inject({ op, kind: "outage" });
    assert.equal(why(await off(e, "A")), "venue_cannot_say", op);
    assert.equal(await count(e, "written_off"), 0);
    assert.equal(why(await off(e, "A")), "done");
  }
});

void test("refused when the clock gives no time, or an earlier one than the attempt", async () => {
  let shift: number | null = 0;
  const inner = manualClock();
  const clock = { now: () => (shift === null ? Number.NaN : inner.now() + shift) };
  const v = venue(inner, { uniqueClientOrderIds: false });
  const e = await executor(clock, [v]);
  v.inject({ op: "submit", kind: "timeout", applied: false });
  await e.submit(intent("A", REST));
  shift = null;
  assert.equal(why(await off(e, "A")), "clock_invalid");
  shift = -DAY;
  assert.equal(why(await off(e, "A")), "landing_window");
  shift = DAY;
  assert.equal(why(await off(e, "A")), "done");
});

void test("refused while the order is open at the venue, and what was found is taken: it is cancelled the usual way", async () => {
  const { e, v, clock } = await inDoubt();
  v.landDelayed();
  clock.advance(DAY);
  assert.equal(why(await off(e, "A")), "open_at_venue");
  assert.deepEqual([e.order("A")?.status, e.order("A")?.mayStillLand], ["open", false]);
  assert.equal((await e.cancel("A"))?.status, "cancelled");
  assert.equal(why(await off(e, "A")), "nothing_held");
  assert.equal(await count(e, "written_off"), 0);
  assert.equal(await sent(e, "B"), "accepted");
});

void test("refused for an order that holds nothing, was never sent, or is being sent", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  await e.submit(intent("filled", LONG));
  assert.equal(why(await off(e, "filled")), "nothing_held");
  await e.submit(intent("no", { ...REST, userEligible: true, qty: 0n }));
  assert.equal(why(await off(e, "no")), "unknown_order");
  for (let n = 0; n < 3; n++) v.inject({ op: "submit", kind: "outage" });
  await e.submit(intent("out", REST));
  assert.equal(why(await off(e, "out")), "nothing_held");
  for (let n = 0; n < 3; n++) v.inject({ op: "submit", kind: "timeout", applied: false });
  await e.submit(intent("flying", REST));
  clock.advance(DAY);
  // Asked for again: that call is under way, has had no answer, and may send once more.
  v.inject({ op: "submit", kind: "timeout", applied: false });
  const release = v.holdNext("findOrders");
  const p = e.submit(intent("flying", REST));
  await tick();
  assert.equal(why(await off(e, "flying")), "in_flight");
  release();
  await p;
  // Recorded and never sent: its process stopped there. A cancel ends it.
  const cut = [
    ...(await e.log.readAll()),
    { type: "intent", key: "P", intent: intent("P", REST), at: T0 },
  ];
  const next = await executor(clock, [v], memoryLog(cut as ExecEvent[]));
  assert.equal(why(await off(next, "P")), "not_sent_use_cancel");
  await next.cancel("P");
  assert.equal(why(await off(next, "P")), "nothing_held");
  assert.equal(await count(next, "written_off"), 0);
});

void test("an order whose process stopped while it was being sent can be written off after the windows", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  const cut = [
    ...(await e.log.readAll()),
    { type: "intent", key: "A", intent: intent("A", REST), at: T0 },
    { type: "attempt", key: "A", attempt: 1, windowMs: 1_000, at: T0 },
  ] as ExecEvent[];
  const next = await executor(clock, [v], memoryLog(cut), ONE);
  assert.equal(why(await off(next, "A")), "landing_window");
  clock.advance(2 * WINDOW + 1);
  assert.equal(why(await off(next, "A")), "done");
  assert.equal(await sent(next, "B"), "accepted");
});

void test("the last attempt starts the windows, not the first", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v], memoryLog(), { maxAttempts: 1 });
  v.inject({ op: "submit", kind: "timeout", applied: false });
  await e.submit(intent("A", REST));
  clock.advance(2 * WINDOW);
  v.inject({ op: "submit", kind: "timeout", applied: false });
  await e.submit(intent("A", REST));
  assert.equal(e.order("A")?.attempts, 2);
  clock.advance(2 * WINDOW);
  assert.equal(why(await off(e, "A")), "landing_window");
  clock.advance(1);
  assert.equal(why(await off(e, "A")), "done");
});

void test("a key written off is never sent again, also on a venue with unique client ids, and never makes a second order or fill", async () => {
  for (const unique of [true, false]) {
    const clock = manualClock();
    const v = venue(clock, { uniqueClientOrderIds: unique });
    const e = await executor(clock, [v], memoryLog(), { maxAttempts: 1 });
    v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1_000 });
    await e.submit(intent("A", LONG));
    clock.advance(DAY);
    assert.equal(why(await off(e, "A")), "done");
    const attempts = await count(e, "attempt");
    // It was abandoned already where a second send was never safe.
    const reason = unique
      ? "abandoned:written_off"
      : "abandoned:unknown_fate_without_unique_client_ids";
    for (let n = 0; n < 2; n++)
      assert.equal(await sent(e, "A"), unique ? reason : "abandoned:written_off");
    assert.equal(await count(e, "attempt"), attempts);
    v.landDelayed();
    await e.reconcile();
    // It is there after all: a repeat reports it, and sends nothing.
    assert.equal(await sent(e, "A"), "accepted");
    assert.deepEqual([v.truth().orders.length, v.truth().fills.length], [1, 1]);
    assert.equal(e.order("A")?.filledQty, 10n);
    assert.equal(await count(e, "fill"), 1);
    await assertMatchesVenue(e, [v]);
  }
});

void test("an order that lands filled after its write-off is recorded, counted again beyond the limit, and reported on every pass", async () => {
  const { e, v, clock } = await inDoubt({ limitPriceMicro: 450_000n });
  clock.advance(DAY);
  assert.equal(why(await off(e, "A")), "done");
  assert.equal(await sent(e, "B"), "accepted");
  v.landDelayed();
  for (let n = 0; n < 2; n++) assert.deepEqual(await codes(e), ["landed_after_write_off:A"]);
  assert.deepEqual([e.order("A")?.status, e.order("A")?.filledQty], ["filled", 10n]);
  // Twenty held where ten are allowed: nothing more is bought, and selling makes room again.
  assert.equal(e.expectedBalances("sim-a")?.positions[C], 20n);
  assert.equal(await sent(e, "D", { qty: 1n }), "limit:max_position");
  const out = { side: "sell", limitPriceMicro: 390_000n } as const;
  assert.equal(await sent(e, "S", { ...out, qty: 11n }), "accepted");
  assert.equal(await sent(e, "E", { qty: 1n }), "accepted");
  assert.equal(await sent(e, "F", { qty: 1n }), "limit:max_position");
  await assertMatchesVenue(e, [v]);
  // The report survives a restart, and a later write-off does not hide it.
  assert.equal(why(await off(e, "A")), "landed_after_write_off");
  assert.deepEqual(await codes(await executor(clock, [v], e.log, ONE)), [
    "landed_after_write_off:A",
  ]);
});

void test("an order that lands open after its write-off takes its limits again until it is cancelled, and is cancelled", async () => {
  const { e, v, clock } = await inDoubt();
  clock.advance(DAY);
  await off(e, "A");
  v.landDelayed();
  // Found, but the cancel cannot be made yet: it counts.
  v.inject({ op: "cancel", kind: "outage" });
  for (let n = 0; n < 3; n++) if (e.order("A")?.status !== "open") await e.reconcile();
  assert.equal(e.order("A")?.status, "open");
  assert.equal(await sent(e, "B"), "limit:max_open_orders");
  assert.deepEqual(await codes(e), ["landed_after_write_off:A"]);
  assert.deepEqual([e.order("A")?.status, e.order("A")?.confirmed], ["cancelled", true]);
  assert.equal(await sent(e, "B"), "accepted");
  await assertMatchesVenue(e, [v]);
});

void test("limits are released once, whichever way the order ends: write-off, cancel, fill, or late landing after a write-off", async () => {
  const CAP = { limits: { ...LIMITS, maxPositionContracts: 20n } };
  /** How many contracts can still be bought. */
  const room = async (e: Executor): Promise<number> => {
    let n = 0;
    while ((await sent(e, `probe${String(n)}`, { qty: 1n })) === "accepted") n += 1;
    return n;
  };
  const ends: Record<
    string,
    [number, (x: { e: Executor; v: SimulatedVenue }) => Promise<unknown>]
  > = {
    "still in doubt": [10, () => Promise.resolve()],
    "written off": [20, ({ e }) => off(e, "A")],
    "written off twice, and cancelled": [
      20,
      async ({ e }) => {
        await off(e, "A");
        await e.cancel("A");
        await off(e, "A");
        await e.reconcile();
      },
    ],
    "cancelled, then written off": [
      20,
      async ({ e }) => {
        await e.cancel("A");
        assert.equal(why(await off(e, "A")), "done");
      },
    ],
    "landed and filled": [
      10,
      async ({ e, v }) => {
        v.landDelayed();
        await e.reconcile();
        assert.equal(why(await off(e, "A")), "nothing_held");
      },
    ],
    "written off, landed and filled": [
      10,
      async ({ e, v }) => {
        await off(e, "A");
        v.landDelayed();
        await e.reconcile();
        await off(e, "A");
      },
    ],
  };
  for (const [what, [left, end]] of Object.entries(ends)) {
    const { e, v, clock } = await inDoubt({ limitPriceMicro: 450_000n }, CAP);
    clock.advance(DAY);
    await end({ e, v });
    assert.equal(await room(e), left, what);
    await assertMatchesVenue(e, [v]);
  }
});

void test("a sell in doubt is written off like a buy", async () => {
  const clock = manualClock();
  const v = venue(clock, { startingPositions: { [C]: 50n } });
  const e = await executor(clock, [v], memoryLog(), {
    maxAttempts: 1,
    ...ONE,
    limits: { ...LIMITS, maxOpenOrders: 1 },
  });
  v.inject({ op: "submit", kind: "timeout", applied: false });
  await e.submit(intent("S", { ...LONG, side: "sell", limitPriceMicro: 390_000n }));
  clock.advance(DAY);
  assert.equal(await sent(e, "B"), "limit:max_open_orders");
  assert.equal(why(await off(e, "S")), "done");
  assert.equal(await sent(e, "B"), "accepted");
});

void test("a write-off neither lifts an emergency stop nor is stopped by one, and the late order is still cancelled", async () => {
  const { e, v, clock } = await inDoubt();
  const report = await e.emergencyStop("halt");
  assert.deepEqual(report.mayStillLand, ["A"]);
  clock.advance(DAY);
  assert.equal(why(await off(e, "A")), "done");
  assert.equal(e.stopped, true);
  for (const key of ["A", "B"]) assert.notEqual(await sent(e, key), "accepted");
  assert.equal(v.truth().orders.length, 0);
  const next = await executor(clock, [v], e.log, ONE);
  assert.equal(next.stopped, true);
  assert.equal(await sent(next, "B"), "emergency_stop");
  v.landDelayed();
  await next.emergencyStop("again");
  assert.equal(v.truth().orders[0]?.status, "cancelled");
  assert.deepEqual(await codes(next), ["landed_after_write_off:A"]);
  await assertMatchesVenue(next, [v]);
});

// ── a fill record that can never be read ─────────────────────────────────

/** Order A, of 1,000 at 0.41, filled by a record without a usable time: the venue says filled, the feed cannot. */
async function unreadable(): Promise<{
  e: Executor;
  v: SimulatedVenue;
  clock: ManualClock;
  deps: Partial<ExecutorDeps>;
}> {
  const clock = manualClock();
  let bad = false;
  const v = venue({ now: () => (bad ? Number.NaN : clock.now()) });
  const deps = { limits: { ...LIMITS, maxOrderNotionalMicro: null, maxPositionContracts: 1_500n } };
  const e = await executor(clock, [v], memoryLog(), deps);
  await e.submit(intent("A", { ...REST, qty: 1_000n, limitPriceMicro: 410_000n }));
  bad = true;
  v.setBook(C, [], lv([400_000, 1_000]));
  bad = false;
  v.setBook(C, [], lv([420_000, 100_000]));
  await e.reconcile();
  assert.deepEqual([e.order("A")?.status, e.order("A")?.filledQty], ["filled", 0n]);
  return { e, v, clock, deps };
}

void test("fills that cannot be read: the operator must accept exactly the number the venue states, and nothing is released", async () => {
  const { e, v, clock, deps } = await unreadable();
  assert.equal(await sent(e, "over", { qty: 501n }), "limit:max_position");
  for (const acceptUnreadQty of [undefined, 0n, 999n, 1_001n])
    assert.equal(
      why(await off(e, "A", acceptUnreadQty === undefined ? {} : { acceptUnreadQty })),
      "unread_fills:1000",
    );
  assert.equal(await count(e, "written_off"), 0);
  const done = await off(e, "A", { acceptUnreadQty: 1_000n });
  assert.ok(done.done && !done.repeated);
  assert.deepEqual([done.order.acceptedUnreadQty, done.order.writtenOff], [1_000n, null]);
  for (const again of [false, true]) {
    const x = again ? await executor(clock, [v], e.log, deps) : e;
    assert.equal(why(await off(x, "A", { acceptUnreadQty: 1_000n })), "repeated");
    // The contracts were bought: they still count, once.
    assert.equal(await sent(x, "over", { qty: 501n }), "limit:max_position");
  }
  assert.equal(await count(e, "written_off"), 1);
  const last = await executor(clock, [v], e.log, deps);
  assert.equal(await sent(last, "fits", { qty: 500n }), "accepted");
  // The record is still reported, and the account is not called balanced.
  const [r] = await last.reconcile();
  assert.deepEqual(r.discrepancies.map((d) => d.code).sort(), [
    "balance_mismatch",
    "fill_quantity_mismatch",
    "unreadable_record",
  ]);
});

void test("fills that cannot be read count as bought today for good; once accepted, as bought on the day of the write-off", async () => {
  /** Contracts of another market that can be bought today under the policy's daily limit, in hundreds. */
  const today = async (e: Executor, v: SimulatedVenue, tag: string): Promise<number> => {
    for (let n = 0; ; n++) {
      const contractId = `${tag}${String(n)}`;
      v.setBook(contractId, [], lv([500_000, 100_000]));
      const r = await sent(e, contractId, { contractId, qty: 100n, limitPriceMicro: 500_000n });
      if (r !== "accepted") {
        assert.equal(r, "limit:policy_day");
        return n;
      }
    }
  };
  const fresh = async (accept: boolean, days: number): Promise<number> => {
    const { e, v, clock } = await unreadable();
    if (accept) assert.equal(why(await off(e, "A", { acceptUnreadQty: 1_000n })), "done");
    clock.advance(days * DAY);
    return today(e, v, "m");
  };
  const held = await fresh(false, 0);
  assert.equal(await fresh(false, 1), held, "without the operator it never ages");
  // Accepted at the worst price and fee it could have: what counted before still does, today.
  assert.equal(await fresh(true, 0), held);
  const next = await fresh(true, 1);
  assert.ok(next > held, `${String(next)} after a day, ${String(held)} on it`);
});

void test("a record read after it was accepted replaces what was accepted: it counts once", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const deps = { limits: { ...LIMITS, maxPositionContracts: 25n } };
  const e = await executor(clock, [v], memoryLog(), deps);
  await e.submit(intent("A", LONG));
  // The log as it stands before the fill was read, with an acceptance of all of it.
  const events = await e.log.readAll();
  const read = events.filter((x) => x.type !== "fill" && x.type !== "cursor");
  const by: ExecEvent = { type: "written_off", key: "A", ...WORDS, unreadQty: 10n, at: T0 };
  const next = await executor(clock, [v], memoryLog([...read, by]), deps);
  assert.equal(next.order("A")?.acceptedUnreadQty, 10n);
  assert.equal(await sent(next, "over", { qty: 16n }), "limit:max_position");
  await next.reconcile();
  assert.deepEqual([next.order("A")?.acceptedUnreadQty, next.order("A")?.filledQty], [0n, 10n]);
  assert.equal(await sent(next, "over2", { qty: 16n }), "limit:max_position");
  assert.equal(await sent(next, "fits", { qty: 15n }), "accepted");
  assert.equal(why(await off(next, "A")), "repeated");
  await assertMatchesVenue(next, [v]);
});

/** An executor on a log written by hand, over a venue that holds nothing of it. */
const byHand = async (events: readonly ExecEvent[]): Promise<Executor> => {
  const clock = manualClock(T0 + DAY);
  const v = venue(clock);
  const start = await (await executor(clock, [v])).log.readAll();
  return executor(clock, [v], memoryLog([...start, ...events]));
};
const INTENT: ExecEvent = { type: "intent", key: "A", intent: intent("A", LONG), at: T0 };
const ATTEMPT: ExecEvent = { type: "attempt", key: "A", attempt: 1, windowMs: 1_000, at: T0 };
const fillOf = (qty: bigint, fillId = "f"): ExecEvent => ({
  type: "fill",
  venueId: "sim-a",
  key: "A",
  fill: {
    fillId,
    venueOrderId: "o1",
    clientOrderId: "A",
    contractId: C,
    side: "buy",
    qty,
    priceMicro: 420_000n,
    feeMicro: 0n,
    liquidity: "taker",
    at: T0,
  },
  at: T0,
});
const filled = (venueFilledQty: bigint): ExecEvent[] => [
  { type: "acked", key: "A", venueOrderId: "o1", at: T0 },
  {
    type: "venue_state",
    key: "A",
    status: "filled",
    venueFilledQty,
    rejectReason: null,
    confirmed: true,
    at: T0,
  },
];
const accept = (unreadQty: bigint, at = T0): ExecEvent => ({
  type: "written_off",
  key: "A",
  ...WORDS,
  unreadQty,
  at,
});

void test("refused when the venue contradicts itself: a fill of an order it does not hold, or a finished order it no longer shows", async () => {
  const fillOnly = await byHand([INTENT, ATTEMPT, fillOf(4n)]);
  assert.equal(why(await off(fillOnly, "A")), "venue_cannot_say");
  const gone = await byHand([INTENT, ATTEMPT, ...filled(10n)]);
  assert.equal(why(await off(gone, "A", { acceptUnreadQty: 10n })), "venue_cannot_say");
  for (const e of [fillOnly, gone]) assert.equal(await count(e, "written_off"), 0);
});

void test("a finished sell whose fills cannot be read holds no limit: there is nothing to write off", async () => {
  const clock = manualClock();
  let bad = false;
  const v = venue(
    { now: () => (bad ? Number.NaN : clock.now()) },
    { startingPositions: { [C]: 50n } },
  );
  const e = await executor(clock, [v]);
  await e.submit(intent("S", { ...REST, side: "sell", limitPriceMicro: 600_000n }));
  bad = true;
  v.setBook(C, lv([600_000, 10]), []);
  bad = false;
  await e.reconcile();
  assert.deepEqual([e.order("S")?.status, e.order("S")?.filledQty], ["filled", 0n]);
  assert.equal(why(await off(e, "S")), "nothing_held");
  assert.equal(why(await off(e, "S", { acceptUnreadQty: 10n })), "nothing_held");
});

void test("the events of a write-off, applied: what is accepted never shrinks, passes neither the venue's number nor a record, and a fill alone makes a written-off order count", async () => {
  const view = async (...events: ExecEvent[]) =>
    (await byHand([INTENT, ATTEMPT, ...events])).order("A")?.acceptedUnreadQty;
  assert.equal(await view(...filled(10n), accept(10n), accept(4n)), 10n);
  assert.equal(await view(...filled(10n), fillOf(4n), accept(6n)), 6n);
  assert.equal(await view(...filled(10n), fillOf(4n), accept(6n), fillOf(1n, "g")), 5n);
  assert.equal(await view(...filled(4n), accept(10n)), 4n);
  const s = fold([INTENT, { ...ATTEMPT, at: T0 + 9 }, { ...ATTEMPT, at: T0 }]);
  const o = s.orders.get("A");
  assert.ok(o);
  // A clock that went back between two attempts does not shorten the wait.
  assert.equal(o.attemptedAt, T0 + 9);
  for (const e of [
    { type: "timed_out", key: "A", at: T0 },
    { type: "absent", key: "A", at: T0 },
  ] as const)
    apply(s, e);
  assert.deepEqual([maybeLive(o), landedAfterWriteOff(o)], [true, false]);
  apply(s, accept(0n));
  assert.deepEqual([maybeLive(o), landedAfterWriteOff(o)], [false, false]);
  apply(s, fillOf(1n));
  assert.deepEqual([maybeLive(o), landedAfterWriteOff(o)], [true, true]);
});

void test("accepted fills count against the policy's position and total limits like the buy they stand for", async () => {
  const deps = {
    limits: {
      ...LIMITS,
      maxOrderNotionalMicro: null,
      maxOpenNotionalMicro: null,
      maxPositionContracts: 10n ** 9n,
    },
  };
  /** An account that bought 1,000 of C at 0.41: read from the feed, or unreadable and accepted. */
  const start = async (readable: boolean) => {
    const clock = manualClock();
    let bad = false;
    const v = venue({ now: () => (bad ? Number.NaN : clock.now()) });
    const e = await executor(clock, [v], memoryLog(), deps);
    await e.submit(intent("A", { ...REST, qty: 1_000n, limitPriceMicro: 410_000n }));
    bad = !readable;
    v.setBook(C, [], lv([400_000, 1_000]));
    bad = false;
    await e.reconcile();
    const r = await off(e, "A", { acceptUnreadQty: 1_000n });
    assert.equal(why(r), readable ? "nothing_held" : "done");
    return { e, v, clock };
  };
  // $2,000 a position: $1,800 more of C does not fit beside it, and fits by itself elsewhere.
  for (const readable of [true, false]) {
    const { e, v } = await start(readable);
    const big = { qty: 3_000n, limitPriceMicro: 600_000n } as const;
    assert.equal(await sent(e, "same", big), "limit:policy_position");
    v.setBook("other", [], lv([600_000, 100_000]));
    assert.equal(await sent(e, "other", { ...big, contractId: "other" }), "accepted");
  }
  /** Orders of 200 at 0.50 bought over the days until the total limit stops them. */
  const total = async (readable: boolean): Promise<number> => {
    const { e, v, clock } = await start(readable);
    for (let n = 0, bought = 0; n < 1_000; n++) {
      const contractId = `m${String(Math.floor(bought / 15))}`;
      v.setBook(contractId, [], lv([500_000, 100_000]));
      const over = {
        contractId,
        qty: 200n,
        limitPriceMicro: 500_000n,
        validUntil: clock.now() + 1,
      };
      const r = await sent(e, `t${String(n)}`, over);
      if (r === "limit:policy_total") return bought;
      if (r === "accepted") bought += 1;
      else {
        assert.match(r, /policy_(?:day|week)$/);
        clock.advance(DAY);
      }
    }
    return assert.fail("no total limit");
  };
  const [real, accepted] = [await total(true), await total(false)];
  // The worst price and fee differ from the real ones by less than one such order.
  assert.ok(
    accepted <= real && accepted >= real - 1,
    `${String(accepted)} against ${String(real)}`,
  );
});
