/**
 * What must hold on every order log, memory or database: the store contract,
 * a crash at every write, executors racing on one log, and writes of unknown
 * outcome. `durability.test.ts` runs it on the memory log and
 * `order-log-db.test.ts` on the database's. Used only by tests.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { Executor, type ExecutorDeps } from "./executor.ts";
import { fold, LogConflict, memoryLog, type ExecEvent, type ExecLogStore } from "./order-log.ts";
import type { SimulatedVenue } from "./sim-venue.ts";
import type { Clock } from "./types.ts";
import {
  assertMatchesVenue,
  C,
  executor,
  faultyLog,
  intent,
  LIMITS,
  manualClock,
  T0,
  tick,
  USD,
  venue,
  WINDOW,
  type ManualClock,
} from "./test-kit.ts";

/** One log: each call gives a new handle on it, as another process would have. */
export type OpenLog = () => ExecLogStore;

/** One event of every kind, in an order a log could hold them, with the values that are easy to lose. */
export const EVERY_KIND: readonly ExecEvent[] = [
  {
    type: "baseline",
    venueId: "sim-a",
    cashMicro: 123_456_789_012_345_678_901_234_567_890n,
    // Names an object could reorder, inherit or read as something else.
    positions: Object.fromEntries(
      [
        ["zeta", 0n],
        ["10", 3n],
        ["__proto__", 4n],
        ["$n", 5n],
        ["", 6n],
        ["a\0b\ud800", 7n],
      ].filter(([k]) => k !== ""),
    ) as Record<string, bigint>,
    cursor: 0,
    at: T0 + 0.125,
  },
  { type: "intent", key: "A", intent: intent("A"), at: T0 },
  {
    type: "blocked",
    key: "",
    reason: 'nul \0, half \udfff, "quotes", \\u0000 and ünïcode 🏈',
    at: T0,
  },
  { type: "intent", key: "U", intent: intent("U", { userEligible: undefined }), at: T0 },
  { type: "attempt", key: "A", attempt: 1, windowMs: 1_000, at: T0 + 1 },
  { type: "not_sent", key: "A", at: T0 + 2 },
  { type: "timed_out", key: "A", at: T0 + 3 },
  { type: "absent", key: "A", at: T0 + 4 },
  { type: "abandoned", key: "A", reason: "expired", at: T0 + 5 },
  { type: "acked", key: "A", venueOrderId: "sim-a-o1", at: T0 + 6 },
  {
    type: "venue_state",
    key: "A",
    status: "open",
    venueFilledQty: 0n,
    rejectReason: null,
    confirmed: false,
    at: T0 + 7,
  },
  { type: "cancel_requested", key: "A", at: T0 + 8 },
  {
    type: "fill",
    venueId: "sim-a",
    key: null,
    fill: {
      fillId: "f1",
      venueOrderId: "sim-a-o1",
      clientOrderId: "",
      contractId: C,
      side: "sell",
      qty: 5n,
      priceMicro: 420_000n,
      feeMicro: 0n,
      liquidity: "maker",
      at: 0,
    },
    at: T0 + 9,
  },
  { type: "cursor", venueId: "sim-a", seq: 7, at: T0 + 10 },
  { type: "stop", reason: "", at: T0 + 11 },
  { type: "stop", reason: "a second stop is accepted", at: T0 + 12 },
  { type: "written_off", key: "A", reason: "lost", operator: "ops", unreadQty: 9n, at: 1e300 },
];

/** Append events one after another through one handle. */
export async function fill(log: ExecLogStore, events: readonly ExecEvent[]): Promise<void> {
  const seen = (await log.readAll()).length;
  for (const [i, e] of events.entries()) await log.append(e, seen + i, {});
}

const isConflict = (e: unknown): boolean => e instanceof LogConflict;
const types = async (log: ExecLogStore): Promise<string[]> =>
  (await log.readAll()).map((e) => e.type);
const BUY = { tif: "GTC" as const, limitPriceMicro: 300_000n, validUntil: T0 + 3_600_000 };

/** A log that stops for good at its nth write, as a process that dies does: the call never returns. */
function dyingLog(
  inner: ExecLogStore,
  dies: { at: number; written: boolean },
): { log: ExecLogStore; dead: Promise<void> } {
  let died = (): void => undefined;
  const dead = new Promise<void>((done) => {
    died = done;
  });
  let n = 0;
  const either = async <T>(write: () => Promise<T>): Promise<T> => {
    n += 1;
    if (n < dies.at) return write();
    if (n === dies.at && dies.written) await write();
    died();
    return new Promise<never>(() => undefined);
  };
  const log: ExecLogStore = {
    ...inner,
    append: (e, after, ticket) => either(() => inner.append(e, after, ticket)),
    appendStop: (e, ticket) => either(() => inner.appendStop(e, ticket)),
  };
  return { log, dead };
}

/** The operations a crash is put into, each on an account it finds as described. */
const WORK: Readonly<
  Record<string, { before?: (h: Here) => Promise<void>; run: (h: Here) => Promise<unknown> }>
> = {
  "a submit that fills": { run: ({ e }) => e.submit(intent("A")) },
  "a submit that times out, was lost, and is sent again": {
    run: ({ e, v }) => {
      v.inject({ op: "submit", kind: "timeout", applied: false });
      return e.submit(intent("A"));
    },
  },
  "a submit that times out and was placed": {
    run: ({ e, v }) => {
      v.inject({ op: "submit", kind: "timeout", applied: true });
      return e.submit(intent("A", BUY));
    },
  },
  "a submit that times out and lands later": {
    run: ({ e, v }) => {
      v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 50 });
      return e.submit(intent("A", BUY));
    },
  },
  "a cancel": {
    before: async ({ e }) => {
      await e.submit(intent("A", BUY));
    },
    run: ({ e, v }) => {
      v.inject({ op: "cancel", kind: "late_fill", qty: 3n });
      return e.cancel("A");
    },
  },
  "a reconcile that finds an order and its fill": {
    before: async ({ e, v }) => {
      v.inject(
        { op: "submit", kind: "timeout", applied: true },
        ...(["findOrders", "findOrders", "listEvents"] as const).map(
          (op) => ({ op, kind: "outage" }) as const,
        ),
      );
      await e.submit(intent("A"));
    },
    run: ({ e }) => e.reconcile(),
  },
  "an emergency stop": {
    before: async ({ e, v }) => {
      await e.submit(intent("A", BUY));
      await e.submit(intent("B", BUY));
      v.inject({ op: "submit", kind: "outage" }, { op: "submit", kind: "outage" });
      v.inject({ op: "submit", kind: "outage" });
      await e.submit(intent("D", BUY));
    },
    run: ({ e }) => e.emergencyStop("halt"),
  },
  "a write-off": {
    before: async ({ e, v, clock }) => {
      // Lost for good, and never sent again once the process has seen the stop of its retries.
      for (let n = 0; n < 3; n++) v.inject({ op: "submit", kind: "timeout", applied: false });
      await e.submit(intent("A", BUY));
      clock.advance(2 * WINDOW + 1);
    },
    run: ({ e }) => e.writeOff({ key: "A", reason: "lost", operator: "ops" }),
  },
};
interface Here {
  readonly e: Executor;
  readonly v: SimulatedVenue;
  readonly clock: ManualClock;
}

/**
 * Register the suite for one kind of log.
 * @param kind names the log in the test titles
 * @param newLog makes an empty log, keeping the given clock's time for what is written to it
 */
export function logSuite(kind: string, newLog: (clock?: Clock) => OpenLog): void {
  void test(`${kind}: every kind of event comes back exactly as written, on another handle`, async () => {
    const open = newLog();
    await fill(open(), EVERY_KIND);
    const back = await open().readAll();
    assert.deepStrictEqual(
      back,
      EVERY_KIND.map((e) => ({ ...e })),
    );
    for (const [i, e] of back.entries()) {
      const given = EVERY_KIND[i];
      assert.ok(Object.isFrozen(e));
      if (e.type === "baseline" && given.type === "baseline")
        assert.deepEqual(Object.entries(e.positions), Object.entries(given.positions));
    }
    // Minus zero is zero on every log.
    await open().append({ type: "stop", reason: "", at: -0 }, back.length, {});
    assert.ok(Object.is((await open().readAll()).at(-1)?.at, 0));
    await assert.rejects(
      open().append({ type: "stop", reason: "x" } as ExecEvent, back.length + 1, {}),
      /the log is refused/,
    );
    assert.equal((await open().readAll()).length, back.length + 1);
  });

  void test(`${kind}: a writer that has not seen every event is refused, and can tell its own write from another's`, async () => {
    const open = newLog();
    const [a, b] = [open(), open()];
    const [mine, theirs, never] = [{}, {}, {}];
    const stop = (reason: string): ExecEvent => ({ type: "stop", reason, at: T0 });
    assert.equal(await a.wrote(0, mine), false);
    await a.append(stop("a"), 0, mine);
    // The same event from two writers is still two writes: only one of them has the place.
    await assert.rejects(b.append(stop("a"), 0, theirs), isConflict);
    assert.equal(await a.wrote(0, mine), true);
    await assert.rejects(a.wrote(0, never), isConflict);
    await assert.rejects(b.wrote(0, theirs), isConflict);
    await b.append(stop("b"), 1, theirs);
    await assert.rejects(a.append(stop("c"), 1, {}), isConflict);
    await assert.rejects(a.append(stop("c"), 3, {}));
    assert.deepEqual(await open().readAll(), [stop("a"), stop("b")]);
    // At once: one of them, whichever it is.
    const both = await Promise.allSettled([a.append(stop("x"), 2, {}), b.append(stop("x"), 2, {})]);
    assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((await open().readAll()).length, 3);
  });

  void test(`${kind}: a stop takes the next place, whatever its writer has seen; a log holds one, and each writer can find its own`, async () => {
    const open = newLog();
    const [a, b] = [open(), open()];
    const halt = (reason: string) => ({ type: "stop", reason, at: T0 }) as const;
    const other: ExecEvent = { type: "blocked", key: "k", reason: "r", at: T0 };
    const [mine, theirs] = [{}, {}];
    assert.equal(await a.placeOf(mine), null);
    await fill(b, [other, other]);
    assert.deepEqual(await a.appendStop(halt("a"), mine), { place: 3, written: true });
    assert.deepEqual(await b.appendStop(halt("b"), theirs), { place: 3, written: false });
    const again = {};
    assert.deepEqual(await a.appendStop(halt("c"), again), { place: 3, written: false });
    assert.equal(await a.placeOf(again), null);
    // The first write of another writer, as the stop was the first of its own.
    const [c, first] = [open(), {}];
    await c.appendStop(halt("d"), first);
    assert.equal(await c.placeOf(first), null);
    assert.deepEqual([await a.placeOf(mine), await b.placeOf(theirs)], [3, null]);
    assert.equal(await a.wrote(2, mine), true);
    // An ordinary write is refused past it, as past any other event.
    await assert.rejects(b.append(other, 2, {}), isConflict);
    await b.append(other, 3, {});
    assert.deepEqual(await open().readAll(), [other, other, halt("a"), other]);
    await assert.rejects(
      a.appendStop({ type: "stop", reason: "x" } as ReturnType<typeof halt>, {}),
      /the log is refused/,
    );
    // Several at once, on an empty log.
    const fresh = newLog();
    const all = await Promise.all(["x", "y", "z"].map((r) => fresh().appendStop(halt(r), {})));
    assert.deepEqual(all.map((r) => [r.place, r.written]).sort(), [
      [1, false],
      [1, false],
      [1, true],
    ]);
    assert.equal((await fresh().readAll()).length, 1);
  });

  for (const [what, work] of Object.entries(WORK))
    void test(`${kind}: a crash at every write of ${what}: a restart from the log places nothing twice and ends as the venue`, async () => {
      let crashes = 0;
      for (const unique of [true, false])
        for (const written of [false, true])
          for (let at = 1; ; at++) {
            const clock = manualClock();
            const v = venue(clock, { uniqueClientOrderIds: unique });
            const open = newLog(clock);
            const before = await executor(clock, [v], open());
            await work.before?.({ e: before, v, clock });
            const { log, dead } = dyingLog(open(), { at, written });
            const e = await executor(clock, [v], log);
            const run = work.run({ e, v, clock }).then(() => "finished" as const);
            if ((await Promise.race([run, dead])) === "finished") break;
            crashes += 1;
            // Whatever does not need the log goes on for a moment; nothing more can be sent.
            await tick();
            const where = `${String(unique)}, ${String(written)}, write ${String(at)}`;
            v.clearFaults();
            const sent = v.truth().orders.length + v.truth().delayed;
            assert.ok(sent <= 2, where);
            const next = await executor(clock, [v], open());
            // The caller asks again, as it would not know: the key still stands for one order.
            await next
              .submit(intent("A", what.includes("fills") ? {} : BUY))
              .catch((x: unknown) => assert.fail(`${where}: ${String(x)}`));
            v.landDelayed();
            for (let n = 0; n < 2; n++) await next.reconcile();
            const stopped = (await types(open())).includes("stop");
            assert.equal(next.stopped, stopped, where);
            if (stopped) {
              assert.ok(
                v.truth().orders.every((o) => o.status !== "open"),
                where,
              );
            }
            await assertMatchesVenue(next, [v]);
            // Whatever is left in doubt can still be ended, once.
            clock.advance(2 * WINDOW + 1);
            for (const o of next.orders().filter((x) => x.mayStillLand)) {
              const off = { key: o.key, reason: "lost", operator: "ops" };
              const first = await next.writeOff(off);
              assert.ok(
                first.done,
                `${where}: ${JSON.stringify(first, (_k, x: unknown) => (typeof x === "bigint" ? String(x) : x))}`,
              );
              assert.equal(first.repeated, o.writtenOff !== null, where);
              const second = await next.writeOff(off);
              assert.ok(second.done && second.repeated, where);
            }
            assert.deepEqual(next.state(), fold(await open().readAll()), where);
          }
      assert.ok(crashes >= 4, `only ${String(crashes)} crashes`);
    });

  void test(`${kind}: two executors on one log, one key: one order at the venue, whoever wins, and the loser must reload`, async () => {
    for (const unique of [true, false]) {
      const clock = manualClock();
      const v = venue(clock, { uniqueClientOrderIds: unique });
      const open = newLog();
      await executor(clock, [v], open());
      const [a, b] = [await executor(clock, [v], open()), await executor(clock, [v], open())];
      const out = await Promise.allSettled([a.submit(intent("A")), b.submit(intent("A"))]);
      const lost = out.filter((r) => r.status === "rejected");
      assert.ok(lost.length >= 1, "both were told they placed it");
      for (const r of lost) assert.ok(isConflict(r.reason), String(r.reason));
      for (const x of [a, b]) {
        if (!x.lost) continue;
        const sends = v.truth().orders.length;
        await assert.rejects(x.submit(intent("other")), isConflict);
        await assert.rejects(x.cancel("A"), isConflict);
        assert.equal(v.truth().orders.length, sends);
      }
      const c = await executor(clock, [v], open());
      const again = await c.submit(intent("A"));
      assert.ok(again.accepted);
      await c.reconcile();
      assert.equal(v.truth().orders.length, 1);
      assert.equal(v.truth().positions[C], 10n);
      assert.equal((await types(open())).filter((t) => t === "intent").length, 1);
      await assertMatchesVenue(c, [v]);
    }
  });

  void test(`${kind}: executors racing for the last room under a limit never pass it together`, async () => {
    const clock = manualClock();
    const v = venue(clock);
    const open = newLog();
    const limits = { ...LIMITS, maxPositionContracts: 25n };
    const start = (): Promise<Executor> => executor(clock, [v], open(), { limits });
    await start();
    let won = 0;
    for (let round = 0; round < 4; round++) {
      const racers = await Promise.all([start(), start(), start()]);
      const out = await Promise.allSettled(
        racers.map((x, i) => x.submit(intent(`r${String(round)}-${String(i)}`))),
      );
      won += out.filter((r) => r.status === "fulfilled" && r.value.accepted).length;
      for (const r of out) if (r.status === "rejected") assert.ok(isConflict(r.reason));
      const last = await start();
      await last.reconcile();
      assert.ok((v.truth().positions[C] ?? 0n) <= 25n);
    }
    assert.ok(won >= 1);
    const last = await start();
    // Two orders of ten fit, and no more.
    for (const k of ["x", "y", "z"]) await last.submit(intent(k));
    assert.equal(v.truth().positions[C], 20n);
    await assertMatchesVenue(last, [v]);
  });

  void test(`${kind}: a write that landed and was not confirmed is found, for every write of a day's work: nothing is written or sent twice`, async () => {
    const day = async (made: (clock: Clock) => ExecLogStore) => {
      const clock = manualClock();
      const log = made(clock);
      const v = venue(clock, { uniqueClientOrderIds: false });
      const e = await executor(clock, [v], log);
      v.inject({ op: "submit", kind: "timeout", applied: false }, { op: "submit", kind: "outage" });
      await e.submit(intent("lost", BUY));
      await e.submit(intent("late", BUY));
      await e.submit(intent("no", { qty: 9_999n }));
      await e.submit(intent("A"));
      await e.cancel("late");
      clock.advance(2 * WINDOW + 1);
      const off = await e.writeOff({ key: "lost", reason: "lost", operator: "ops" });
      assert.ok(off.done && !off.repeated);
      await e.reconcile();
      const stop = await e.emergencyStop("halt");
      assert.deepEqual(stop.unconfirmed, []);
      await assertMatchesVenue(e, [v]);
      return { events: await log.readAll(), orders: v.truth().orders.length };
    };
    const plain = await day((clock) => memoryLog([], clock));
    const kinds = new Set(plain.events.map((e) => e.type));
    assert.equal(kinds.size, 15, [...kinds].join());
    for (let at = 1; at <= plain.events.length; at++) {
      let n = 0;
      const got = await day((clock) =>
        faultyLog(newLog(clock)(), {
          after: () => {
            n += 1;
            if (n === at) throw new Error("the answer was lost");
          },
        }),
      );
      assert.deepEqual(got, plain, `write ${String(at)}, ${plain.events[at - 1]?.type ?? ""}`);
    }
  });

  void test(`${kind}: while it is not known whether a write landed, nothing is written or sent; then the work goes on from the truth`, async () => {
    for (const landed of [true, false])
      for (const type of ["intent", "attempt", "acked", "fill"] as const) {
        const clock = manualClock();
        const v = venue(clock);
        const open = newLog();
        const inner = open();
        const down = { on: false, once: true };
        const log: ExecLogStore = {
          ...inner,
          append: async (e, after, ticket) => {
            if (down.on) throw new Error("no connection");
            if (down.once && e.type === type) {
              down.on = true;
              down.once = false;
              if (landed) await inner.append(e, after, ticket);
              throw new Error("no answer");
            }
            return inner.append(e, after, ticket);
          },
          wrote: (after, ticket) =>
            down.on ? Promise.reject(new Error("no connection")) : inner.wrote(after, ticket),
          readAll: () => inner.readAll(),
        };
        const e = await executor(clock, [v], log);
        await assert.rejects(e.submit(intent("A")), /no connection/);
        const sent = v.truth().orders.length;
        assert.equal(sent, type === "intent" || type === "attempt" ? 0 : 1);
        await assert.rejects(e.submit(intent("B")), /no connection/);
        assert.equal(v.truth().orders.length, sent, "something was sent");
        down.on = false;
        const again = await e.submit(intent("A"));
        assert.ok(again.accepted, type);
        assert.equal(v.truth().orders.length, 1, `${type}: placed twice`);
        await e.reconcile();
        await assertMatchesVenue(e, [v]);
        // The log can be opened again: no second intent under the key.
        assert.deepEqual((await executor(clock, [v], open())).state(), e.state());
      }
  });

  void test(`${kind}: a stop reaches the log past another executor's writes, closes that one's orders too, and no executor of the log sends again`, async () => {
    const clock = manualClock();
    const v = venue(clock);
    const open = newLog();
    const a = await executor(clock, [v], open());
    const b = await executor(clock, [v], open());
    await b.submit(intent("B", BUY));
    const report = await a.emergencyStop("halt");
    assert.deepEqual(report, { reason: "halt", closed: ["B"], unconfirmed: [], mayStillLand: [] });
    assert.deepEqual([a.stopped, a.lost], [true, true]);
    assert.deepEqual(a.state(), fold(await open().readAll()));
    assert.equal(v.truth().orders[0]?.status, "cancelled");
    assert.equal(b.stopped, false);
    await assert.rejects(b.submit(intent("B2")), isConflict);
    assert.equal(v.truth().orders.length, 1);
    const c = await executor(clock, [v], open());
    const out = await c.submit(intent("C"));
    assert.equal(out.accepted ? "" : out.reason, "emergency_stop");
    await assertMatchesVenue(c, [v]);
  });

  void test(`${kind}: executors stopped at the same moment, over and over, all end stopped with nothing open`, async () => {
    const clock = manualClock();
    const v = venue(clock);
    const open = newLog();
    const first = await executor(clock, [v], open());
    for (const k of ["A", "B", "D"]) await first.submit(intent(k, BUY));
    const all = await Promise.all([1, 2, 3].map(() => executor(clock, [v], open())));
    await Promise.all(all.map((e, i) => e.emergencyStop(`halt ${String(i)}`)));
    assert.ok(v.truth().orders.every((o) => o.status === "cancelled"));
    assert.equal((await types(open())).filter((t) => t === "stop").length, 1);
    const last = await executor(clock, [v], open());
    assert.deepEqual((await last.emergencyStop("again")).unconfirmed, []);
    await last.reconcile();
    await assertMatchesVenue(last, [v]);
  });

  void test(`${kind}: two operators write one order off at once: one event, and its limits are released once`, async () => {
    const clock = manualClock();
    const v = venue(clock, { uniqueClientOrderIds: false });
    const open = newLog(clock);
    const deps: Partial<ExecutorDeps> = {
      limits: { ...LIMITS, maxPositionContracts: 15n, maxOrderNotionalMicro: 500n * USD },
    };
    const first = await executor(clock, [v], open(), deps);
    v.inject({ op: "submit", kind: "timeout", applied: false });
    await first.submit(intent("A", BUY));
    clock.advance(2 * WINDOW + 1);
    const pair = await Promise.all([1, 2].map(() => executor(clock, [v], open(), deps)));
    const out = await Promise.allSettled(
      pair.map((e, i) => e.writeOff({ key: "A", reason: "lost", operator: `ops ${String(i)}` })),
    );
    assert.deepEqual(out.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    const last = await executor(clock, [v], open(), deps);
    const again = await last.writeOff({ key: "A", reason: "lost", operator: "ops 3" });
    assert.ok(again.done && again.repeated);
    assert.equal((await types(open())).filter((t) => t === "written_off").length, 1);
    const late = { validUntil: clock.now() + 1 };
    const over = await last.submit(intent("over", { ...late, qty: 16n }));
    assert.equal(over.accepted ? "" : over.reason, "limit:max_position");
    assert.ok((await last.submit(intent("fits", { ...late, qty: 15n }))).accepted);
  });
}
