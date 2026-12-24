/**
 * The findings of A7's independent review, one test or more for each: every
 * test here fails without the change it is for.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apply,
  emptyState,
  fold,
  LogConflict,
  LogFailure,
  mayStillLand,
  memoryLog,
  type ExecEvent,
  type ExecLogStore,
} from "./order-log.ts";
import type { Executor, StopReport } from "./executor.ts";
import {
  assertMatchesVenue,
  C,
  executor,
  faultyLog,
  intent,
  LIMITS,
  lv,
  manualClock,
  T0,
  tick,
  venue,
  WINDOW,
} from "./test-kit.ts";

const DAY = 86_400_000;
const REST = { tif: "GTC", limitPriceMicro: 300_000n, validUntil: T0 + 30 * DAY } as const;
/** Room for one order of ten, sent once a call. */
const ONE = {
  limits: { ...LIMITS, maxOpenOrders: 1, maxPositionContracts: 10n },
  maxAttempts: 1,
};
const off = (key: string) => ({ key, reason: "lost", operator: "ops" });
const LATE = { op: "submit", kind: "delayed_apply", afterCalls: 1_000 } as const;
const OUT = { op: "submit", kind: "outage" } as const;

const submitted = async (e: Executor, key: string): Promise<string> => {
  const out = await e.submit(intent(key, REST));
  return out.accepted ? "accepted" : out.reason;
};
const why = async (e: Executor, key: string): Promise<string> => {
  const out = await e.writeOff(off(key));
  return out.done ? (out.repeated ? "repeated" : "done") : out.reason;
};
/** Order A's first request is still on its way: it holds its limits, cannot be written off yet, and a stop reports it. */
const stillInDoubt = async (e: Executor): Promise<void> => {
  assert.equal(e.order("A")?.mayStillLand, true);
  assert.equal(await submitted(e, "B"), "limit:max_open_orders");
  assert.equal(await why(e, "A"), "landing_window");
  const [r] = await e.reconcile();
  assert.deepEqual(
    r.discrepancies.map((d) => d.code),
    ["may_still_land"],
  );
  assert.deepEqual((await e.emergencyStop("halt")).mayStillLand, ["A"]);
};

// ── F1 ──

void test("F1: two executors, no crash: the second one's attempt that was not sent does not clear the first one's, which lands", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const log = memoryLog([], clock);
  const x = await executor(clock, [v], log, ONE);
  v.inject(LATE);
  const release = v.holdNext("submit");
  const first = x.submit(intent("A", REST)).catch((e: unknown) => e);
  await tick();
  const y = await executor(clock, [v], log, ONE);
  v.inject(OUT);
  assert.equal(await submitted(y, "A"), "accepted");
  assert.equal(y.order("A")?.status, "not_placed");
  await stillInDoubt(y);
  release();
  assert.ok((await first) instanceof LogConflict);
  v.landDelayed();
  await y.reconcile();
  assert.equal(v.truth().orders[0]?.status, "cancelled");
  await y.reconcile();
  await assertMatchesVenue(y, [v]);
});

void test("F1: a process that died before it logged the time-out: an outage, or a write too slow to send after, says nothing of the first request", async () => {
  for (const next of ["outage", "slow write"] as const) {
    const clock = manualClock();
    const v = venue(clock);
    const inner = memoryLog([], clock);
    let died = false;
    const dying = faultyLog(inner, {
      before: (e) => {
        died ||= e.type === "timed_out";
        if (died) throw new Error("died");
      },
    });
    const x = await executor(clock, [v], dying, ONE);
    v.inject(LATE);
    await assert.rejects(x.submit(intent("A", REST)), /died/);
    let slow = next === "slow write";
    const log = faultyLog(inner, {
      after: (e) => {
        if (!slow || e.type !== "attempt") return;
        slow = false;
        clock.advance(WINDOW + 1);
      },
    });
    const y = await executor(clock, [v], log, ONE);
    if (next === "outage") v.inject(OUT);
    await submitted(y, "A");
    assert.equal(v.truth().orders.length, 0);
    assert.equal((await inner.readAll()).at(-1)?.type, "not_sent");
    await stillInDoubt(y);
  }
});

void test("F1: no event about a later attempt clears an earlier one's doubt, except that the order was found", () => {
  const key = "A";
  const at = T0;
  const attempt = (n: number): ExecEvent => ({
    type: "attempt",
    key,
    attempt: n,
    windowMs: WINDOW,
    at,
  });
  const base: ExecEvent[] = [{ type: "intent", key, intent: intent(key), at }, attempt(1)];
  const after: readonly ExecEvent[] = [
    { type: "not_sent", key, at },
    { type: "absent", key, at },
    { type: "abandoned", key, reason: "x", at },
    { type: "cancel_requested", key, at },
    { type: "stop", reason: "x", at },
    { type: "written_off", key, reason: "x", operator: "ops", unreadQty: 0n, at },
  ];
  for (const first of [[], [{ type: "timed_out", key, at }]] as ExecEvent[][])
    for (const e of after) {
      const s = emptyState();
      for (const x of [...base, ...first, attempt(2), e, { type: "not_sent", key, at }] as const)
        apply(s, x);
      const o = s.orders.get(key);
      assert.ok(o && mayStillLand(o), `${e.type} after ${String(first.length)}`);
    }
  // One attempt, and it was not sent: no doubt.
  const o = fold([
    ...base,
    { type: "not_sent", key, at },
    attempt(2),
    { type: "not_sent", key, at },
  ]);
  assert.equal(o.orders.get(key)?.inDoubt, false);
});

// ── F2 ──

void test("F2: a stop is logged and carried out although another executor added a venue this one was not given; that venue is unconfirmed", async () => {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  const log = memoryLog([], clock);
  const x = await executor(clock, [a], log);
  await x.submit(intent("A", REST));
  const y = await executor(clock, [a, b], log);
  await y.submit(intent("B", { ...REST, venueId: "sim-b" }));
  const r = await x.emergencyStop("halt");
  assert.deepEqual(r.closed, ["A"]);
  assert.deepEqual([...r.unconfirmed].sort(), ["B", "venue:sim-b"]);
  assert.equal(fold(await log.readAll()).stopped?.reason, "halt");
  assert.equal(a.truth().orders[0]?.status, "cancelled");
  await assert.rejects(y.submit(intent("Y")), LogConflict);
  // Nothing else can start without the venue.
  await assert.rejects(executor(clock, [a], log), /sim-b, which was not given/);
});

// ── F3 ──

/** A log whose calls stop answering once `hang` is set. */
const hanging = (inner: ExecLogStore): { log: ExecLogStore; hang: (which: string) => void } => {
  let hung = "";
  const or = <T>(name: string, run: () => Promise<T>): Promise<T> =>
    hung.includes(name) ? new Promise<never>(() => undefined) : run();
  return {
    log: {
      append: (e, n, t) => or("append", () => inner.append(e, n, t)),
      appendStop: (e, t) => or("append", () => inner.appendStop(e, t)),
      wrote: (n, t) => or("wrote", () => inner.wrote(n, t)),
      placeOf: (t) => or("wrote", () => inner.placeOf(t)),
      readAll: () => inner.readAll(),
    },
    hang: (which) => {
      hung = which;
    },
  };
};

void test("F3: with a log that never answers, a stop cancels at every venue at once, before it waits; an order whose send is under way is withdrawn when the venue answers", async () => {
  for (const which of ["append", "append wrote"]) {
    const clock = manualClock();
    const a = venue(clock);
    const b = venue(clock, { venueId: "sim-b" });
    const { log, hang } = hanging(memoryLog([], clock));
    const e = await executor(clock, [a, b], log);
    await e.submit(intent("A", REST));
    await e.submit(intent("B", { ...REST, venueId: "sim-b" }));
    const release = a.holdNext("submit");
    void e.submit(intent("S", REST));
    await tick();
    // One venue that does not answer does not hold up the other.
    const answer = a.holdNext("listOpenOrders");
    hang(which);
    void e.emergencyStop("halt");
    assert.equal(e.stopped, true);
    await tick();
    assert.equal(b.truth().orders[0]?.status, "cancelled", which);
    answer();
    await tick();
    release();
    await tick();
    assert.deepEqual(
      a.truth().orders.map((o) => o.status),
      ["cancelled", "cancelled"],
      which,
    );
  }
});

void test("F3: a request that reaches the venue only after the stop went through it is withdrawn before the log is waited for", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const { log, hang } = hanging(memoryLog([], clock));
  const e = await executor(clock, [v], log);
  // It lands at the second call from now: after the stop's look at the open orders.
  v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1 });
  const release = v.holdNext("submit");
  void e.submit(intent("S", REST));
  await tick();
  hang("append wrote");
  void e.emergencyStop("halt");
  await tick();
  assert.equal(v.truth().orders.length, 0);
  release();
  await tick();
  assert.deepEqual(
    v.truth().orders.map((o) => o.status),
    ["cancelled"],
  );
});

void test("F3: a cancel the venue did not take is sent again although the log is dead", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const { log, hang } = hanging(memoryLog([], clock));
  const failing: ExecLogStore = {
    ...log,
    appendStop: () => Promise.reject(new Error("no connection")),
    wrote: () => Promise.reject(new Error("no connection")),
    placeOf: () => Promise.reject(new Error("no connection")),
  };
  const e = await executor(clock, [v], failing);
  await e.submit(intent("A", REST));
  hang("");
  v.inject({ op: "cancel", kind: "outage" });
  const r = await e.emergencyStop("halt");
  assert.deepEqual([...r.unconfirmed].sort(), ["A", "log:stop_not_recorded"]);
  assert.equal(v.truth().orders[0]?.status, "cancelled");
});

void test("F3: a stop whose time is up is in the log, and reads the log again only once, to report every order in it", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog([], clock);
  let reads = 0;
  const log: ExecLogStore = {
    ...inner,
    appendStop: (e, t) => {
      clock.advance(10_001);
      return inner.appendStop(e, t);
    },
    readAll: () => {
      reads += 1;
      return inner.readAll();
    },
  };
  const e = await executor(clock, [v], log);
  const other = await executor(clock, [v], inner);
  await other.submit(intent("B", REST));
  reads = 0;
  const r = await e.emergencyStop("halt");
  assert.deepEqual([reads, r.closed, r.unconfirmed], [1, [], ["B", "log:not_recorded"]]);
  assert.equal(fold(await inner.readAll()).stopped?.reason, "halt");
  assert.equal(v.truth().orders[0]?.status, "cancelled");
  assert.deepEqual(e.state(), fold(await inner.readAll()));
});

void test("F3: what a stop did at the venues is logged once the log answers", async () => {
  const clock = manualClock();
  const v = venue(clock);
  let down = false;
  const inner = memoryLog([], clock);
  const fail = (): Promise<never> => Promise.reject(new Error("no connection"));
  const log: ExecLogStore = {
    append: (e, n, t) => (down ? fail() : inner.append(e, n, t)),
    appendStop: (e, t) => (down ? fail() : inner.appendStop(e, t)),
    wrote: (n, t) => (down ? fail() : inner.wrote(n, t)),
    placeOf: (t) => (down ? fail() : inner.placeOf(t)),
    readAll: () => inner.readAll(),
  };
  const e = await executor(clock, [v], log);
  for (const k of ["A", "B"]) await e.submit(intent(k, REST));
  // The last contracts trade while the cancel is on its way.
  v.inject({ op: "cancel", kind: "late_fill", qty: 4n });
  down = true;
  const first = await e.emergencyStop("halt");
  assert.deepEqual(first.closed, []);
  assert.deepEqual([...first.unconfirmed].sort(), ["A", "B", "log:stop_not_recorded"]);
  assert.ok(v.truth().orders.every((o) => o.status === "cancelled"));
  down = false;
  const again = await e.emergencyStop("halt");
  assert.deepEqual([again.closed, again.unconfirmed], [["A", "B"], []]);
  assert.equal(e.order("A")?.filledQty, 4n);
  await assertMatchesVenue(e, [v]);
});

void test("F3: a stop writes for ten seconds at most, by the clock: the venues are done, the rest is unconfirmed, and another call finishes", async () => {
  const clock = manualClock();
  const v = venue(clock);
  let slow = false;
  const log = faultyLog(memoryLog([], clock), {
    before: () => {
      if (slow) clock.advance(4_000);
    },
  });
  const e = await executor(clock, [v], log);
  for (const k of ["A", "B", "D"]) await e.submit(intent(k, REST));
  const began = clock.now();
  slow = true;
  const first = await e.emergencyStop("halt");
  assert.ok(v.truth().orders.every((o) => o.status === "cancelled"));
  assert.ok(first.unconfirmed.includes("log:not_recorded"));
  assert.ok(first.unconfirmed.includes("D"));
  // The order under way when the time was up is finished; no other is begun.
  assert.ok(clock.now() - began <= 10_000 + 3 * 4_000, String(clock.now() - began));
  slow = false;
  const again: StopReport = await e.emergencyStop("halt");
  assert.deepEqual(again.unconfirmed, []);
  await e.reconcile();
  await assertMatchesVenue(e, [v]);
});

void test("R3-1: a stop is logged at once although another executor writes before every event; what follows it is tried six times and then reported", async () => {
  for (const [times, closed, unconfirmed] of [
    [5, ["A"], []],
    [Infinity, [], ["A", "log:not_recorded"]],
  ] as const) {
    const clock = manualClock();
    const v = venue(clock);
    const inner = memoryLog([], clock);
    let on = false;
    let others = 0;
    let reads = 0;
    const log: ExecLogStore = {
      ...inner,
      append: async (e, n, t) => {
        if (on && others < times) {
          others += 1;
          await inner.append({ type: "blocked", key: "z", reason: "another's", at: T0 }, n, {});
        }
        return inner.append(e, n, t);
      },
      readAll: () => {
        reads += 1;
        return inner.readAll();
      },
    };
    const e = await executor(clock, [v], log);
    await e.submit(intent("A", REST));
    const before = (await inner.readAll()).length;
    on = true;
    reads = 0;
    const r = await e.emergencyStop("halt");
    assert.deepEqual([r.closed, r.unconfirmed], [closed, unconfirmed]);
    assert.equal(reads, 5);
    assert.equal((await inner.readAll())[before]?.type, "stop");
    assert.equal(v.truth().orders[0]?.status, "cancelled");
    assert.equal(e.stopped, true);
  }
});

void test("R3-1: a stop that lands behind another executor's events, or finds one there: the state is the log's afterwards, nothing under way writes over it, and a second call closes", async () => {
  for (const theirs of [false, true]) {
    const clock = manualClock();
    const v = venue(clock);
    const log = memoryLog([], clock);
    const e = await executor(clock, [v], log);
    const other = await executor(clock, [v], log);
    // Its own request is on its way when the other one writes.
    const release = v.holdNext("submit");
    const sent = e.submit(intent("A", REST)).then(
      () => "answered",
      (x: unknown) => x,
    );
    await tick();
    const next = await executor(clock, [v], log);
    await next.submit(intent("B", REST));
    if (theirs) await next.emergencyStop("theirs");
    const r = await e.emergencyStop("mine");
    assert.equal(r.reason, theirs ? "theirs" : "mine");
    assert.deepEqual([e.stopped, e.lost], [true, true]);
    assert.deepEqual(e.state(), fold(await log.readAll()));
    release();
    assert.ok((await sent) instanceof LogConflict);
    assert.ok(v.truth().orders.every((o) => o.status === "cancelled"));
    assert.deepEqual((await e.emergencyStop("again")).unconfirmed, []);
    assert.deepEqual(e.state(), fold(await log.readAll()));
    assert.equal((await log.readAll()).filter((x) => x.type === "stop").length, 1);
    await assert.rejects(other.submit(intent("Y", REST)), LogConflict);
  }
});

void test("R3-1: a stop behind another executor's events goes on to the log while one venue is dead: what landed late at the other is withdrawn too", async () => {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  const log = memoryLog([], clock);
  const e = await executor(clock, [a, b], log);
  await (await executor(clock, [a, b], log)).submit(intent("no", { userEligible: false }));
  // It lands at the second call from now: after the stop's first look at the open orders.
  a.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1 });
  await a.submitOrder({
    clientOrderId: "late",
    contractId: C,
    side: "buy",
    qty: 3n,
    limitPriceMicro: 300_000n,
    tif: "GTC",
  });
  b.holdNext("listOpenOrders");
  void e.emergencyStop("halt");
  await tick();
  assert.deepEqual(
    a.truth().orders.map((o) => o.status),
    ["cancelled"],
  );
});

void test("R3-1: another executor's stop at the very next place is not taken for this one's", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const log = memoryLog([], clock);
  const [e, other] = [await executor(clock, [v], log), await executor(clock, [v], log)];
  await other.emergencyStop("theirs");
  assert.equal((await e.emergencyStop("mine")).reason, "theirs");
  assert.deepEqual(e.state(), fold(await log.readAll()));
});

void test("R3-1: a stopped executor settles a write of unknown outcome on the next stop call, which then has nothing left to report", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog([], clock);
  let down = false;
  const no = (): Promise<never> => Promise.reject(new Error("no connection"));
  const log: ExecLogStore = {
    ...inner,
    append: (e, n, t) => (down ? no() : inner.append(e, n, t)),
    wrote: (n, t) => (down ? no() : inner.wrote(n, t)),
  };
  const e = await executor(clock, [v], log);
  await e.emergencyStop("halt");
  down = true;
  await assert.rejects(e.submit(intent("A", REST)), LogFailure);
  assert.deepEqual((await e.emergencyStop("again")).unconfirmed, ["log:not_recorded"]);
  down = false;
  assert.deepEqual((await e.emergencyStop("again")).unconfirmed, []);
});

void test("R3-1: of two stops at once on one executor, the one that ends later does not bring back an older state", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const log = memoryLog([], clock);
  const e = await executor(clock, [v], log);
  const refuse = async (): Promise<void> => {
    await (await executor(clock, [v], log)).submit(intent("no", { userEligible: false }));
  };
  await refuse();
  // It has read the log and has only the venue's feed left to read.
  const release = v.holdNext("listEvents");
  const first = e.emergencyStop("halt");
  await tick();
  await refuse();
  await e.emergencyStop("again");
  const now = fold(await log.readAll());
  assert.deepEqual(e.state(), now);
  release();
  await first;
  assert.deepEqual(e.state(), now);
});

void test("R3-1: an earlier write of unknown outcome does not keep the stop out of the log", async () => {
  for (const landed of [true, false]) {
    const clock = manualClock();
    const v = venue(clock);
    const inner = memoryLog([], clock);
    let down = false;
    const log: ExecLogStore = {
      ...inner,
      append: async (e, n, t) => {
        if (e.type !== "blocked") return inner.append(e, n, t);
        if (landed) await inner.append(e, n, t);
        down = true;
        throw new Error("no answer");
      },
      // Its place cannot be asked for; the rest of the log works.
      wrote: (n, t) => (down ? Promise.reject(new Error("no connection")) : inner.wrote(n, t)),
    };
    const e = await executor(clock, [v], log);
    await e.submit(intent("A", REST));
    await assert.rejects(e.submit(intent("no", { userEligible: false })), LogFailure);
    const r = await e.emergencyStop("halt");
    assert.deepEqual([r.closed, r.unconfirmed], [["A"], []], String(landed));
    assert.deepEqual(e.state(), fold(await inner.readAll()));
  }
});

void test("R3-1: a stop whose write arrives after it was looked for and not found is in the log once, and the next call finds it", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog([], clock);
  let late: (() => Promise<unknown>) | null = null;
  const log: ExecLogStore = {
    ...inner,
    appendStop: (e, t) => {
      if (late) return inner.appendStop(e, t);
      late = () => inner.appendStop(e, t);
      return Promise.reject(new Error("no answer"));
    },
    // The log takes nothing else before the late one is there.
    append: (e, n, t) => (late ? Promise.reject(new Error("busy")) : inner.append(e, n, t)),
  };
  const e = await executor(clock, [v], log);
  const first = await e.emergencyStop("halt");
  assert.deepEqual(first.unconfirmed, ["log:stop_not_recorded"]);
  const write: (() => Promise<unknown>) | null = late;
  assert.ok(write);
  await (write as () => Promise<unknown>)();
  assert.deepEqual((await e.emergencyStop("again")).unconfirmed, []);
  assert.deepEqual(e.state(), fold(await inner.readAll()));
  assert.equal((await inner.readAll()).filter((x) => x.type === "stop").length, 1);
});

/** How one of two venues, or the log, answers during a stop. */
const WAYS = ["healthy", "slow", "never", "fails"] as const;
type Way = (typeof WAYS)[number];

/** Executor x is stopped with an order at each of two venues, sim-b and the log answering as told. */
async function stopWith(way: { b: Way; log: Way }, raced: boolean) {
  const clock = manualClock();
  const a = venue(clock);
  const b = venue(clock, { venueId: "sim-b" });
  const inner = memoryLog([], clock);
  let open = (): void => undefined;
  const slow = new Promise<void>((done) => {
    open = done;
  });
  let on = false;
  const answer = async <T>(run: () => Promise<T>): Promise<T> => {
    if (on && way.log === "fails") throw new Error("no connection");
    if (on && way.log === "never") return new Promise<never>(() => undefined);
    if (on && way.log === "slow") await slow;
    return run();
  };
  const log: ExecLogStore = {
    append: (e, n, t) => answer(() => inner.append(e, n, t)),
    appendStop: (e, t) => answer(() => inner.appendStop(e, t)),
    wrote: (n, t) => answer(() => inner.wrote(n, t)),
    placeOf: (t) => answer(() => inner.placeOf(t)),
    readAll: () => answer(() => inner.readAll()),
  };
  const x = await executor(clock, [a, b], log);
  await x.submit(intent("A", REST));
  await x.submit(intent("B", { ...REST, venueId: "sim-b" }));
  const other = await executor(clock, [a, b], inner);
  if (raced) await other.submit(intent("no", { userEligible: false }));
  on = true;
  const holds: (() => void)[] = [];
  for (const op of ["listOpenOrders", "cancel", "findOrders", "listEvents"] as const)
    for (let n = 0; n < 40; n++)
      if (way.b === "fails") b.inject({ op, kind: "outage" });
      else if (way.b !== "healthy") holds.push(b.holdNext(op));
  let report: StopReport | null = null;
  const call = x.emergencyStop("halt").then((r) => {
    report = r;
  });
  await tick();
  return {
    a,
    b,
    inner,
    other,
    call,
    clock,
    report: () => report,
    stopLogged: async () => fold(await inner.readAll()).stopped !== null,
    letLogGo: async () => {
      open();
      await tick();
    },
    letVenueGo: async () => {
      for (const go of holds) go();
      await tick();
    },
  };
}

void test("N1: neither a venue nor the log holds the other up in a stop, however each of them answers, and also when another executor has written to the log", async () => {
  for (const raced of [false, true])
    for (const b of WAYS)
      for (const log of WAYS) {
        const what = `sim-b ${b}, log ${log}, ${raced ? "raced" : "alone"}`;
        const s = await stopWith({ b, log }, raced);
        const cancelled = (v: typeof s.a): boolean => v.truth().orders[0]?.status === "cancelled";
        // At once, whatever the others do.
        assert.ok(cancelled(s.a), what);
        assert.equal(cancelled(s.b), b === "healthy", what);
        assert.equal(await s.stopLogged(), log === "healthy", what);
        if (log === "slow") {
          await s.letLogGo();
          assert.ok(await s.stopLogged(), what);
        }
        if (log === "healthy" || log === "slow") {
          // An executor that was open, and one opened now: neither trades.
          await assert.rejects(s.other.submit(intent("Y", REST)), LogConflict, what);
          const next = await executor(s.clock, [s.a, s.b], s.inner);
          assert.equal(await submitted(next, "Y"), "emergency_stop", what);
          assert.equal(s.a.truth().orders.length, 1, what);
        }
        if (b === "slow") {
          assert.equal(s.report(), null, what);
          await s.letVenueGo();
          assert.ok(cancelled(s.b), what);
        }
        if (b === "never" || log === "never") {
          assert.equal(s.report(), null, what);
          continue;
        }
        await s.call;
        const r: StopReport | null = s.report();
        assert.ok(r, what);
        const missing = [
          ...(log === "fails" ? ["A", "B", "log:stop_not_recorded"] : b === "fails" ? ["B"] : []),
          ...(b === "fails" ? ["venue:sim-b"] : []),
        ];
        assert.deepEqual([...r.unconfirmed].sort(), missing.sort(), what);
        assert.deepEqual(r.closed, log === "fails" ? [] : b === "fails" ? ["A"] : ["A", "B"], what);
      }
});

void test("a stop whose log is dead or cannot be read again reports every order: open, not yet placed, and still able to land", async () => {
  for (const lost of [false, true]) {
    const clock = manualClock();
    const v = venue(clock);
    const inner = memoryLog([], clock);
    let down = false;
    const fail = (): Promise<never> => Promise.reject(new Error("no connection"));
    const log: ExecLogStore = {
      append: (e, n, t) => (down && !lost ? fail() : inner.append(e, n, t)),
      appendStop: (e, t) => (down ? fail() : inner.appendStop(e, t)),
      wrote: (n, t) => (down && !lost ? fail() : inner.wrote(n, t)),
      placeOf: (t) => (down ? fail() : inner.placeOf(t)),
      readAll: () => (down ? fail() : inner.readAll()),
    };
    const e = await executor(clock, [v], log, { maxAttempts: 1 });
    await e.submit(intent("open", REST));
    v.inject(OUT);
    await e.submit(intent("not placed", REST));
    v.inject(LATE);
    await e.submit(intent("may land", REST));
    if (lost)
      await (await executor(clock, [v], inner)).submit(intent("no", { userEligible: false }));
    down = true;
    const r = await e.emergencyStop("halt");
    assert.deepEqual(r.mayStillLand, ["may land"], String(lost));
    assert.deepEqual(r.closed, []);
    assert.deepEqual(r.unconfirmed, ["log:stop_not_recorded", "open", "not placed"], String(lost));
    assert.equal(v.truth().orders[0]?.status, "cancelled");
    // Nothing was written past the other executor's event, and the next call finishes.
    down = false;
    const again = await e.emergencyStop("halt");
    assert.deepEqual([again.closed, again.unconfirmed], [["open"], []]);
    assert.deepEqual(again.mayStillLand, ["may land"]);
  }
});

void test("N1: a stop that cannot read the log again still reports only once its first pass at every venue has ended", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog([], clock);
  let down = false;
  const log: ExecLogStore = {
    ...inner,
    readAll: () => (down ? Promise.reject(new Error("no connection")) : inner.readAll()),
  };
  const e = await executor(clock, [v], log);
  await e.submit(intent("A", REST));
  await (await executor(clock, [v], inner)).submit(intent("no", { userEligible: false }));
  down = true;
  const release = v.holdNext("listOpenOrders");
  let done = false;
  const call = e.emergencyStop("halt").finally(() => {
    done = true;
  });
  await tick();
  assert.equal(done, false);
  release();
  assert.deepEqual((await call).unconfirmed, ["A", "log:not_recorded"]);
});

// ── F4 ──

void test("N2: an attempt logged by a clock far ahead can be written off once the log's clock and this one have waited, and not before", async () => {
  for (const ownClock of [true, false]) {
    const real = manualClock();
    const v = venue(real, { uniqueClientOrderIds: false });
    const log = memoryLog([], ownClock ? real : undefined);
    const ahead = await executor({ now: () => real.now() + 365 * DAY }, [v], log, ONE);
    v.inject(LATE);
    await ahead.submit(intent("A", { ...REST, validUntil: T0 + 999 * DAY }));
    real.advance(WINDOW);
    const e = await executor(real, [v], log, ONE);
    // Two windows after the attempt by the log's clock; one after opening by this one.
    real.advance(WINDOW + 1);
    assert.equal(await why(e, "A"), "landing_window");
    real.advance(WINDOW - 1);
    assert.equal(await why(e, "A"), "landing_window");
    real.advance(1);
    // Without a clock of the log's own nothing proves the wait.
    assert.equal(await why(e, "A"), ownClock ? "done" : "landing_window");
  }
  // Opened long ago itself, it still waits for the log's clock.
  const real = manualClock();
  const v = venue(real, { uniqueClientOrderIds: false });
  let skew = 0;
  const e = await executor({ now: () => real.now() + skew }, [v], memoryLog([], real), ONE);
  real.advance(DAY);
  skew = 365 * DAY;
  v.inject(LATE);
  await e.submit(intent("A", { ...REST, validUntil: T0 + 999 * DAY }));
  skew = 0;
  real.advance(2 * WINDOW);
  assert.equal(await why(e, "A"), "landing_window");
  real.advance(1);
  assert.equal(await why(e, "A"), "done");
});

void test("an attempt made while a write-off waits for the venue is not covered by the age of the one before", async () => {
  const real = manualClock();
  let skew = 0;
  const v = venue(real);
  const e = await executor({ now: () => real.now() + skew }, [v], memoryLog([], real), ONE);
  const long = { ...REST, validUntil: T0 + 999 * DAY };
  v.inject(LATE);
  await e.submit(intent("A", long));
  real.advance(DAY);
  const release = v.holdNext("findOrders");
  const asked = e.writeOff(off("A"));
  await tick();
  // The clock is ahead for this attempt only, so its time says nothing.
  skew = 5 * DAY;
  v.inject(LATE);
  await e.submit(intent("A", long));
  skew = 0;
  assert.equal(e.order("A")?.attempts, 2);
  release();
  const out = await asked;
  assert.equal(out.done ? "done" : out.reason, "landing_window");
});

void test("F4: an attempt made with a longer landing window is waited for that long, by an executor with a short one", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const log = memoryLog([], clock);
  const a = await executor(clock, [v], log, { ...ONE, landingWindowMs: 60_000 });
  v.inject(LATE);
  await a.submit(intent("A", REST));
  const b = await executor(clock, [v], log, { ...ONE, landingWindowMs: 1 });
  for (const ms of [3, 119_997]) {
    clock.advance(ms);
    assert.equal(await why(b, "A"), "landing_window");
  }
  clock.advance(1);
  assert.equal(await why(b, "A"), "done");
  // And a longer one of its own is waited for too.
  const o = fold(await log.readAll()).orders.get("A");
  assert.equal(o?.windowMs, 60_000);
});

void test("F4: the longest window counts: of any attempt, and of the executor that is asked", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const log = memoryLog([], clock);
  const start = (landingWindowMs: number): Promise<Executor> =>
    executor(clock, [v], log, { ...ONE, landingWindowMs });
  v.inject(LATE);
  await (await start(5_000)).submit(intent("A", REST));
  // Sent again by one with a short window: the first request can still be on its way.
  v.inject(OUT);
  await (await start(10)).submit(intent("A", REST));
  const wide = await start(20_000);
  clock.advance(10_000);
  assert.equal(await why(await start(10), "A"), "landing_window");
  clock.advance(30_000);
  assert.equal(await why(wide, "A"), "landing_window");
  clock.advance(1);
  assert.equal(await why(wide, "A"), "done");
});

void test("F4: a log without a clock: an executor's own late attempt counts from the attempt, and one opened without a time from the first it has", async () => {
  let t = Number.NaN;
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const log = memoryLog();
  const a = await executor(clock, [v], log, ONE);
  clock.advance(DAY);
  v.inject(LATE);
  await a.submit(intent("A", REST));
  assert.equal(await why(a, "A"), "landing_window");
  const b = await executor({ now: () => t }, [v], log, ONE);
  assert.equal(await why(b, "A"), "clock_invalid");
  t = T0 + 5 * DAY;
  assert.equal(await why(b, "A"), "landing_window");
  t += 2 * WINDOW + 1;
  assert.equal(await why(b, "A"), "done");
});

void test("F4: an attempt logged by a slow clock is not written off early: the log's own clock must agree", async () => {
  for (const ownClock of [true, false]) {
    const real = manualClock();
    const v = venue(real, { uniqueClientOrderIds: false });
    // Hours behind and hours ahead of it.
    const slow = { now: () => real.now() - 5 * 3_600_000 };
    const fast = { now: () => real.now() + 5 * 3_600_000 };
    const log = memoryLog([], ownClock ? real : undefined);
    const a = await executor(slow, [v], log, ONE);
    v.inject(LATE);
    await a.submit(intent("A", REST));
    const b = await executor(fast, [v], log, ONE);
    assert.equal(await why(b, "A"), "landing_window");
    real.advance(2 * WINDOW);
    assert.equal(await why(b, "A"), "landing_window");
    real.advance(1);
    assert.equal(await why(b, "A"), "done", String(ownClock));
  }
});

void test("F4: a log without a clock: an attempt already in it counts from when the executor was opened; a log whose clock fails is a log failure", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const log = memoryLog();
  const a = await executor(clock, [v], log, ONE);
  v.inject(LATE);
  await a.submit(intent("A", REST));
  clock.advance(DAY);
  // Its own attempt, by its own clock.
  const b = await executor(clock, [v], log, ONE);
  assert.equal(await why(b, "A"), "landing_window");
  clock.advance(2 * WINDOW + 1);
  const broken = await executor(
    clock,
    [v],
    { ...log, age: () => Promise.reject(new Error("down")) },
    ONE,
  );
  await assert.rejects(broken.writeOff(off("A")), LogFailure);
  assert.equal(await why(a, "A"), "done");
});

// ── F5 ──

void test("F5: unread fills accepted by a clock that went back count on the day of the purchase, not before it", async () => {
  const clock = manualClock(T0 + 10 * DAY);
  let bad = false;
  const limits = {
    ...LIMITS,
    maxOrderNotionalMicro: null,
    maxOpenNotionalMicro: null,
    maxPositionContracts: 1_000_000n,
  };
  const dayLimit = async (back: number): Promise<number> => {
    // Its fill records have no usable time, so they can never be read.
    const v = venue({ now: () => (bad ? Number.NaN : clock.now()) });
    const e = await executor(clock, [v], memoryLog([], clock), { limits });
    const key = `A${String(back)}`;
    const long = { validUntil: T0 + 60 * DAY };
    v.setBook(C, [], lv([500_000, 1_000]));
    await e.submit(intent(key, { ...REST, ...long, qty: 1_000n, limitPriceMicro: 410_000n }));
    bad = true;
    v.setBook(C, [], lv([400_000, 1_000]));
    bad = false;
    await e.reconcile();
    clock.advance(-back * DAY);
    const w = await e.writeOff({ ...off(key), acceptUnreadQty: 1_000n });
    assert.ok(w.done, JSON.stringify(w.done ? "" : w.reason));
    clock.advance(back * DAY);
    for (let n = 0; ; n++) {
      const contractId = `m${String(back)}-${String(n)}`;
      v.setBook(contractId, [], lv([500_000, 100_000]));
      const out = await e.submit(
        intent(contractId, { ...long, contractId, qty: 100n, limitPriceMicro: 500_000n }),
      );
      if (!out.accepted) {
        assert.equal(out.reason, "limit:policy_day");
        return n;
      }
    }
  };
  const today = await dayLimit(0);
  assert.ok(today > 0);
  assert.equal(await dayLimit(8), today);
});

// ── F6 (the send itself is in durability.test.ts) ──

void test("F6: a cancel whose request could not be logged still keeps this executor from sending the order", async () => {
  const clock = manualClock();
  const v = venue(clock);
  let down = false;
  const inner = memoryLog([], clock);
  const log: ExecLogStore = {
    ...inner,
    append: (e, n, t) =>
      down ? Promise.reject(new Error("no connection")) : inner.append(e, n, t),
  };
  const e = await executor(clock, [v], log, ONE);
  v.inject(OUT);
  await submitted(e, "A");
  down = true;
  await assert.rejects(e.cancel("A"), LogFailure);
  down = false;
  assert.equal(await submitted(e, "A"), "abandoned:cancel_requested");
  assert.equal(v.truth().orders.length, 0);
  // Asked for under a key nothing is known of: the key stays free, whether the call failed or not.
  down = true;
  await assert.rejects(e.submit(intent("no", { userEligible: false })));
  down = false;
  assert.equal(await e.cancel("B"), null);
  assert.equal(await submitted(e, "B"), "accepted");
});

void test("F6: a cancel asked for while the intent is being written stops the send; one of an order that was then refused leaves the key free", async () => {
  for (const refused of [false, true]) {
    const clock = manualClock();
    const v = venue(clock);
    const inner = memoryLog([], clock);
    let go = (): void => undefined;
    const gate = new Promise<void>((done) => {
      go = done;
    });
    let first = true;
    const log: ExecLogStore = {
      ...inner,
      append: async (e, n, t) => {
        if (first && (e.type === "intent" || e.type === "blocked")) {
          first = false;
          await gate;
        }
        return inner.append(e, n, t);
      },
    };
    const e = await executor(clock, [v], log);
    const out = e.submit(intent("A", refused ? { ...REST, qty: 9_999n } : REST));
    await tick();
    const asked = e.cancel("A");
    go();
    assert.equal((await out).accepted, false);
    assert.equal(v.truth().orders.length, 0);
    const o = await asked;
    if (!refused) assert.equal(o?.abandoned, "cancel_requested");
    else {
      assert.equal(o, null);
      assert.equal(await submitted(e, "A"), "accepted");
    }
  }
});

void test("F6: a cancel under a key the executor holds nothing of, when the log fails, does not take the key", async () => {
  const clock = manualClock();
  const v = venue(clock);
  let down = false;
  const inner = memoryLog([], clock);
  const log: ExecLogStore = {
    ...inner,
    wrote: (n, t) => (down ? Promise.reject(new Error("no connection")) : inner.wrote(n, t)),
  };
  const e = await executor(clock, [v], log);
  down = true;
  await assert.rejects(e.cancel("A"), LogFailure);
  down = false;
  assert.equal(await submitted(e, "A"), "accepted");
});

// ── F8 ──

void test("F8: a failure of the log is not reported as a venue's", async () => {
  const clock = manualClock();
  const v = venue(clock);
  let bad = false;
  const log = faultyLog(memoryLog([], clock), {
    before: () => {
      if (bad) throw new Error("the database is down");
    },
  });
  const e = await executor(clock, [v], log);
  await e.submit(intent("A", REST));
  v.setBook(C, [], lv([290_000, 100]));
  bad = true;
  await assert.rejects(
    e.reconcile(),
    (x) => x instanceof LogFailure && /database is down/.test(x.message),
  );
  bad = false;
  assert.equal((await e.reconcile())[0].balanced, true);
});

void test("F8: an executor that is out of date does not say that an order does not exist", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const log = memoryLog([], clock);
  const ask: ((e: Executor) => Promise<unknown>)[] = [
    (e) => e.cancel("A"),
    (e) => e.writeOff(off("A")),
    (e) => e.reconcile(),
  ];
  await executor(clock, [v], log);
  const old = await Promise.all(ask.map(() => executor(clock, [v], log)));
  await (await executor(clock, [v], log)).submit(intent("A", REST));
  for (const [i, run] of ask.entries()) {
    await assert.rejects(run(old[i]), LogConflict, String(i));
    assert.equal(old[i].lost, true);
  }
});

void test("F8: a write-off of an order that landed after its write-off says so, open or filled", async () => {
  for (const limitPriceMicro of [300_000n, 450_000n]) {
    const clock = manualClock();
    const v = venue(clock, { uniqueClientOrderIds: false });
    const e = await executor(clock, [v]);
    v.inject(LATE);
    await e.submit(intent("A", { ...REST, limitPriceMicro }));
    clock.advance(2 * WINDOW + 1);
    assert.equal(await why(e, "A"), "done");
    assert.equal(await why(e, "A"), "repeated");
    v.landDelayed();
    assert.equal(await why(e, "A"), "landed_after_write_off");
    await e.reconcile();
    assert.equal(await why(e, "A"), "landed_after_write_off");
  }
});

void test("F8: a key is at most 200 characters of ordinary text", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const e = await executor(clock, [v]);
  for (const bad of ["x".repeat(201), "", "a\0", "a\ud800"]) {
    const out = await e.submit(intent(bad));
    assert.equal(out.accepted ? "" : out.reason, "invalid_order");
  }
  assert.ok((await e.submit(intent("é".repeat(200)))).accepted);
  assert.throws(
    () => fold([{ type: "intent", key: "x".repeat(201), intent: intent("x".repeat(201)), at: 1 }]),
    /the log is refused/,
  );
});

// ── not checked by the reviewer ──

void test("a venue that says less was filled than it said before: the larger number counts, no limit is released, and it is reported on every pass", () => {
  const key = "A";
  const at = T0;
  const state = (status: "open" | "cancelled", filled: bigint): ExecEvent => ({
    type: "venue_state",
    key,
    status,
    venueFilledQty: filled,
    rejectReason: null,
    confirmed: true,
    at,
  });
  const s = fold([
    { type: "intent", key, intent: intent(key), at },
    { type: "attempt", key, attempt: 1, windowMs: WINDOW, at },
    { type: "acked", key, venueOrderId: "o1", at },
    state("open", 6n),
    state("cancelled", 2n),
  ]);
  const o = s.orders.get(key);
  assert.deepEqual([o?.venueFilledQty, o?.venueSaysQty], [6n, 2n]);
});

void test("the same against an executor: neither reconcile nor a write-off releases what the venue once said was bought", async () => {
  const clock = manualClock();
  let bad = false;
  const v = venue({ now: () => (bad ? Number.NaN : clock.now()) });
  const inner = memoryLog([], clock);
  const e = await executor(clock, [v], inner, ONE);
  await e.submit(intent("A", REST));
  // Four of ten trade, and their record cannot be read.
  bad = true;
  v.setBook(C, [], lv([300_000, 4]));
  bad = false;
  await e.reconcile();
  assert.equal(e.order("A")?.venueFilledQty, 4n);
  // The log of a venue that then took it back: seven once, four now.
  const seven: ExecEvent = {
    type: "venue_state",
    key: "A",
    status: "open",
    venueFilledQty: 7n,
    rejectReason: null,
    confirmed: true,
    at: clock.now(),
  };
  const log = memoryLog([...(await inner.readAll()), seven], clock);
  const f = await executor(clock, [v], log, {
    ...ONE,
    limits: { ...ONE.limits, maxOpenOrders: 5 },
  });
  // Taken once, however often it is read.
  await f.reconcile();
  const length = (await log.readAll()).length;
  await f.reconcile();
  assert.equal((await log.readAll()).length, length);
  await f.cancel("A");
  for (let n = 0; n < 2; n++) {
    const [r] = await f.reconcile();
    assert.ok(r.discrepancies.some((d) => d.code === "venue_fill_reduced" && d.key === "A"));
  }
  assert.equal(f.order("A")?.venueFilledQty, 7n);
  assert.equal(await submitted(f, "B"), "limit:max_position");
  const three = await f.submit(intent("three", { ...REST, qty: 4n }));
  assert.equal(three.accepted ? "" : three.reason, "limit:max_position");
  assert.equal(await why(f, "A"), "unread_fills:7");
  assert.ok((await f.writeOff({ ...off("A"), acceptUnreadQty: 7n })).done);
  const still = await f.submit(intent("four", { ...REST, qty: 4n }));
  assert.equal(still.accepted ? "" : still.reason, "limit:max_position");
});
