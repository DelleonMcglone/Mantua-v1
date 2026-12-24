/**
 * The order log contract, crashes, races and unknown outcomes, on the memory
 * log; and what is checked again between writing an attempt and sending it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { Executor } from "./executor.ts";
import { fold, LogConflict, memoryLog, type ExecEvent, type ExecLogStore } from "./order-log.ts";
import { logSuite } from "./test-log-suite.ts";
import {
  assertMatchesVenue,
  executor,
  faultyLog,
  intent,
  LIMITS,
  manualClock,
  T0,
  tick,
  venue,
  WINDOW,
} from "./test-kit.ts";

logSuite("memory log", (clock) => {
  const log = memoryLog([], clock);
  return () => log;
});

/** A log that runs `during` while the first attempt is being written. */
const slowAttempt = (during: () => void): ExecLogStore => {
  let done = false;
  return faultyLog(memoryLog(), {
    after: (e) => {
      if (e.type !== "attempt" || done) return;
      done = true;
      during();
    },
  });
};
const kinds = async (log: ExecLogStore): Promise<ExecEvent["type"][]> =>
  (await log.readAll()).map((e) => e.type);

void test("an attempt that took too long to write is not sent: expiry, a clock gone back or without a time, and the landing window", async () => {
  for (const [what, ms, validFor, sends] of [
    ["at the end of the window", WINDOW, 60_000, 1],
    ["a moment after the window: written again, and sent", WINDOW + 1, 60_000, 1],
    ["the order's last moment", 499, 500, 1],
    ["expired", 500, 500, 0],
    ["the clock went back: written again, and sent", -1, 60_000, 1],
  ] as const) {
    const clock = manualClock();
    const v = venue(clock);
    const log = slowAttempt(() => {
      clock.advance(ms);
    });
    const e = await executor(clock, [v], log);
    const out = await e.submit(intent("A", { validUntil: T0 + validFor }));
    assert.equal(v.truth().orders.length, sends, what);
    assert.equal(out.accepted, sends === 1, what);
    const late = ms > WINDOW || ms < 0 || ms >= validFor;
    assert.equal((await kinds(log)).filter((t) => t === "not_sent").length, late ? 1 : 0, what);
    // Known not to have been sent: it is in nobody's way.
    assert.equal(e.order("A")?.mayStillLand, false, what);
  }
  let t = T0;
  const v = venue(manualClock());
  const e = await executor(
    { now: () => t },
    [v],
    slowAttempt(() => {
      t = Number.NaN;
    }),
  );
  const out = await e.submit(intent("A"));
  assert.equal(out.accepted ? "" : out.reason, "clock_invalid");
  assert.equal(v.truth().orders.length, 0);
});

void test("a stop or a cancel asked for while the attempt is being written: nothing is sent", async () => {
  for (const ask of ["stop", "cancel"] as const) {
    const clock = manualClock();
    const v = venue(clock);
    const box: { e?: Executor; asked?: Promise<unknown> | undefined } = {};
    const log = slowAttempt(() => {
      box.asked = ask === "stop" ? box.e?.emergencyStop("halt") : box.e?.cancel("A");
    });
    const e = await executor(clock, [v], log);
    box.e = e;
    const out = await e.submit(intent("A", { tif: "GTC", limitPriceMicro: 300_000n }));
    await box.asked;
    assert.equal(out.accepted, false, ask);
    assert.equal(v.truth().orders.length, 0, ask);
    assert.equal(e.order("A")?.mayStillLand, false);
    assert.ok(!["open", "unknown"].includes(e.order("A")?.status ?? ""));
  }
});

void test("the landing window must be a whole number of milliseconds, up to seven days", async () => {
  const clock = manualClock();
  const open = (landingWindowMs: unknown): Promise<Executor> =>
    Executor.open({
      clock,
      log: memoryLog(),
      venues: [],
      venueAllowlist: [],
      limits: LIMITS,
      maxAttempts: 1,
      landingWindowMs: landingWindowMs as number,
    });
  const week = 7 * 86_400_000;
  for (const x of [0, -1, 1.5, Number.NaN, Infinity, "1000", null, undefined, week + 1])
    await assert.rejects(open(x), /landingWindowMs/, String(x));
  for (const x of [1, week]) assert.ok(await open(x));
});

/** A log whose next write of one kind lands and is not confirmed, and that then cannot be asked until it is `up`. */
function lostAnswer(
  inner: ExecLogStore,
  type: ExecEvent["type"],
): { log: ExecLogStore; up: () => void } {
  let state: "fine" | "down" | "over" = "fine";
  const dead = (): void => {
    if (state === "down") throw new Error("no connection");
  };
  return {
    log: {
      append: async (e, seen, ticket) => {
        dead();
        await inner.append(e, seen, ticket);
        if (state === "fine" && e.type === type) state = "down";
        dead();
      },
      appendStop: async (e, ticket) => {
        dead();
        const at = await inner.appendStop(e, ticket);
        if (state === "fine" && e.type === type) state = "down";
        dead();
        return at;
      },
      wrote: async (seen, ticket) => {
        dead();
        return inner.wrote(seen, ticket);
      },
      placeOf: async (ticket) => {
        dead();
        return inner.placeOf(ticket);
      },
      readAll: () => inner.readAll(),
    },
    up: () => {
      state = "over";
    },
  };
}
const REST = { tif: "GTC", limitPriceMicro: 300_000n, validUntil: T0 + 3_600_000 } as const;

void test("a stop whose write landed unconfirmed: orders are cancelled at once, nothing is written over it, and it is in the log once", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const { log, up } = lostAnswer(memoryLog(), "stop");
  const e = await executor(clock, [v], log);
  await e.submit(intent("A", REST));
  const first = await e.emergencyStop("halt");
  assert.ok(first.unconfirmed.includes("log:stop_not_recorded"));
  assert.equal(v.truth().orders[0]?.status, "cancelled");
  assert.deepEqual([e.stopped, e.lost], [true, false]);
  up();
  assert.deepEqual((await e.emergencyStop("again")).unconfirmed, []);
  await e.reconcile();
  assert.equal(e.lost, false);
  assert.equal((await kinds(log)).filter((t) => t === "stop").length, 1);
  await assertMatchesVenue(e, [v]);
});

void test("a stop cancels what is open at the venues before it waits again for a log that does not answer", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog();
  let stops = 0;
  const log: ExecLogStore = {
    ...inner,
    append: (e, seen, ticket) =>
      stops === 0 ? inner.append(e, seen, ticket) : new Promise<never>(() => undefined),
    appendStop: () => {
      stops += 1;
      return stops === 1 ? Promise.reject(new Error("log")) : new Promise<never>(() => undefined);
    },
    wrote: (seen, ticket) => inner.wrote(seen, ticket),
    readAll: () => inner.readAll(),
  };
  const e = await executor(clock, [v], log);
  await e.submit(intent("A", REST));
  void e.emergencyStop("halt");
  await tick();
  assert.equal(v.truth().orders[0]?.status, "cancelled");
});

void test("a write of unknown outcome that another writer's event replaced: the executor is lost, and a stop still works", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog();
  let once = true;
  const log: ExecLogStore = {
    ...inner,
    append: async (e, seen, ticket) => {
      if (once && e.type === "blocked") {
        once = false;
        await inner.append({ type: "blocked", key: "x", reason: "another's", at: T0 }, seen, {});
        throw new Error("no answer");
      }
      return inner.append(e, seen, ticket);
    },
    wrote: (seen, ticket) => inner.wrote(seen, ticket),
    readAll: () => inner.readAll(),
  };
  const e = await executor(clock, [v], log);
  await e.submit(intent("A", REST));
  await assert.rejects(e.submit(intent("no", { userEligible: false })), LogConflict);
  assert.equal(e.lost, true);
  assert.deepEqual((await e.emergencyStop("halt")).unconfirmed, []);
  assert.equal(fold(await inner.readAll()).stopped?.reason, "halt");
});

void test("reconcile on a log another executor has written to is refused, not reported as a venue's failure", async () => {
  const clock = manualClock();
  const v = venue(clock, { uniqueClientOrderIds: false });
  const log = memoryLog();
  v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1_000 });
  const a = await executor(clock, [v], log);
  await a.submit(intent("A", REST));
  const b = await executor(clock, [v], log);
  v.landDelayed();
  await a.reconcile();
  await assert.rejects(b.reconcile(), LogConflict);
});

void test("an attempt logged unconfirmed is known to the next reconcile and the next write-off", async () => {
  for (const next of ["reconcile", "write-off"] as const) {
    const clock = manualClock();
    const v = venue(clock);
    const { log, up } = lostAnswer(memoryLog(), "attempt");
    const e = await executor(clock, [v], log);
    await assert.rejects(e.submit(intent("A", REST)), /no connection/);
    assert.equal(e.order("A")?.attempts, 0);
    up();
    if (next === "reconcile") {
      const [r] = await e.reconcile();
      assert.deepEqual(
        r.discrepancies.map((d) => d.code),
        ["may_still_land"],
      );
    } else {
      const out = await e.writeOff({ key: "A", reason: "lost", operator: "ops" });
      assert.equal(out.done ? "" : out.reason, "landing_window");
    }
    assert.deepEqual(e.state(), fold(await log.readAll()));
  }
});

void test("a stop refused at first and then written unconfirmed ahead of another event: that event is not written over it", async () => {
  const clock = manualClock();
  const v = venue(clock);
  const inner = memoryLog();
  let stops = 0;
  let down = false;
  const log: ExecLogStore = {
    ...inner,
    appendStop: async (e, ticket) => {
      stops += 1;
      if (stops === 1) throw new Error("refused");
      const at = await inner.appendStop(e, ticket);
      if (stops === 2) {
        down = true;
        throw new Error("no answer");
      }
      return at;
    },
    placeOf: (ticket) =>
      down ? Promise.reject(new Error("no connection")) : inner.placeOf(ticket),
    wrote: (seen, ticket) =>
      down ? Promise.reject(new Error("no connection")) : inner.wrote(seen, ticket),
    readAll: () => inner.readAll(),
  };
  const e = await executor(clock, [v], log);
  // Never placed: the stop's first event about it says that it never will be.
  for (let n = 0; n < 3; n++) v.inject({ op: "submit", kind: "outage" });
  await e.submit(intent("A", REST));
  const report = await e.emergencyStop("halt");
  assert.ok(report.unconfirmed.includes("log:stop_not_recorded"));
  // With the stop's outcome open nothing else was tried in its place.
  assert.deepEqual([stops, e.lost], [2, false]);
  down = false;
  await e.reconcile();
  assert.equal(e.order("A")?.abandoned, "emergency_stop");
  assert.equal((await kinds(log)).filter((t) => t === "stop").length, 1);
  await assertMatchesVenue(e, [v]);
});
