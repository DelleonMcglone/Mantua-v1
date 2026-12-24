/**
 * The random failure schedules of the property tests, over any order log:
 * `property.test.ts` runs them on the memory log and `order-log-db.test.ts`
 * on the database's. Used only by tests.
 */

import assert from "node:assert/strict";
import type { Executor } from "./executor.ts";
import { fold, maybeLive, type ExecLogStore } from "./order-log.ts";
import type { Clock } from "./types.ts";
import { seededRng, type Rng } from "./rng.ts";
import type { Fault, SimOp, SimulatedVenue } from "./sim-venue.ts";
import {
  assertMatchesVenue,
  C,
  executor,
  intent,
  LIMITS,
  lv,
  manualClock,
  T0,
  USD,
  venue,
  WINDOW,
} from "./test-kit.ts";

const OPS: readonly SimOp[] = [
  "submit",
  "cancel",
  "findOrders",
  "listOpenOrders",
  "listEvents",
  "balances",
];

export function randomFault(rng: Rng): Fault {
  const op = rng.pick(OPS);
  const roll = rng.int(10);
  if (roll < 2) return { op, kind: "pass" };
  if (roll < 4) return { op, kind: "outage" };
  if (roll < 7) return { op, kind: "timeout", applied: rng.chance(0.5) };
  if (op === "submit") {
    const k = rng.int(4);
    if (k === 0) return { op, kind: "duplicate_ack" };
    if (k === 1) return { op, kind: "partial_fill", maxQty: BigInt(rng.int(40)) };
    if (k === 2) return { op, kind: "reject", reason: "scripted" };
    // The submit times out, a look-up says "absent", and the order lands some calls later.
    return { op, kind: "delayed_apply", afterCalls: 1 + rng.int(rng.chance(0.3) ? 60 : 6) };
  }
  if (op === "cancel") return { op, kind: "late_fill", qty: BigInt(1 + rng.int(60)) };
  return { op, kind: "timeout", applied: false };
}

function randomBook(rng: Rng, v: SimulatedVenue): void {
  const mid = 300_000 + rng.int(40) * 10_000;
  v.setBook(
    C,
    lv([mid - 10_000, 1 + rng.int(80)], [mid - 30_000, 1 + rng.int(200)]),
    lv([mid + 10_000, 1 + rng.int(80)], [mid + 30_000, 1 + rng.int(200)]),
  );
}

/**
 * Limits tight enough to bind in almost every schedule (each venue starts
 * with 300 contracts, so 650 leaves room for 50 more), and the loose ones.
 */
const TIGHT: typeof LIMITS = {
  maxOrderNotionalMicro: 30n * USD,
  maxOpenOrders: 3,
  maxOpenNotionalMicro: 45n * USD,
  maxPositionContracts: 650n,
};
/** What a caller might pass for eligibility that is not exactly `true`. */
const NOT_TRUE: readonly unknown[] = [false, null, undefined, "false", "true", 1, {}];

export interface Tally {
  orders: number;
  fills: number;
  faults: number;
  /** Submissions refused by a limit. */
  limitRefusals: number;
  /** Calls made with an eligibility flag that is not exactly true. */
  ineligibleCalls: number;
  /** Submits that timed out and reached the venue later. */
  lateLandings: number;
  /** Steps taken while the fill feed could not be read. */
  feedDownSteps: number;
  /** Orders an operator wrote off, and those of them that reached the venue all the same. */
  writeOffs: number;
  landedAfterWriteOff: number;
}

export const noTally = (): Tally => ({
  orders: 0,
  fills: 0,
  faults: 0,
  limitRefusals: 0,
  ineligibleCalls: 0,
  lateLandings: 0,
  feedDownSteps: 0,
  writeOffs: 0,
  landedAfterWriteOff: 0,
});

/**
 * One random schedule of orders, cancels, faults, book moves, restarts and
 * (sometimes) a stop. Half the seeds run under tight limits. Eligibility
 * changes from call to call, the fill feed goes unread for stretches, a
 * timed-out submit can land later, and the caller rewrites its own intent
 * object after every call. An operator writes orders off now and then.
 * @param opener given the schedule's clock, opens the log again each time the process "restarts"
 */
export async function scenario(
  seed: number,
  opener: (clock: Clock) => () => ExecLogStore,
): Promise<Tally> {
  const rng = seededRng(seed);
  const clock = manualClock();
  const open = opener(clock);
  const limits = seed % 2 === 0 ? TIGHT : LIMITS;
  const venues = [
    venue(clock, { venueId: "sim-a", startingPositions: { [C]: 300n } }),
    venue(clock, {
      venueId: "sim-b",
      uniqueClientOrderIds: false,
      startingPositions: { [C]: 300n },
    }),
  ];
  let e: Executor = await executor(clock, venues, open(), { maxAttempts: 1 + rng.int(3), limits });
  const keys: string[] = [];
  const made = new Map<string, ReturnType<typeof intent>>();
  const tally = noTally();
  const writtenOff = new Set<string>();
  const attempts = async (): Promise<number> =>
    (await e.log.readAll()).filter((x) => x.type === "attempt").length;
  const waiting = (): number => venues.reduce((a, v) => a + v.truth().delayed, 0);
  /** One call as a caller would make it: its own object, its own eligibility flag, rewritten afterwards. */
  const call = async (it: ReturnType<typeof intent>): Promise<void> => {
    const flag: unknown = rng.chance(0.8) ? true : NOT_TRUE[rng.int(NOT_TRUE.length)];
    const mine = { ...it, userEligible: flag as boolean };
    const before = await attempts();
    const wasStopped = e.stopped;
    const out = await e.submit(mine);
    // The caller's object is not the record: rewriting it must change nothing.
    Object.assign(mine, { qty: 1_000_000n, limitPriceMicro: 990_000n, userEligible: true });
    if (!out.accepted && out.reason.startsWith("limit:")) tally.limitRefusals += 1;
    if (flag !== true) {
      tally.ineligibleCalls += 1;
      assert.equal(out.accepted, false, `seed ${String(seed)}: accepted for a caller not eligible`);
      assert.equal(
        await attempts(),
        before,
        `seed ${String(seed)}: sent for a caller not eligible`,
      );
    }
    if (wasStopped)
      assert.equal(await attempts(), before, `seed ${String(seed)}: sent after the stop`);
  };
  let feedDown = false;
  const steps = 25 + rng.int(25);
  for (let i = 0; i < steps; i++) {
    for (const v of venues)
      if (rng.chance(0.45)) {
        const n = 1 + rng.int(3);
        for (let k = 0; k < n; k++) v.inject(randomFault(rng));
        tally.faults += n;
      }
    // Stretches in which no fill can be read: limits must hold on what the venue said, not on the feed.
    if (rng.chance(0.08)) feedDown = !feedDown;
    if (feedDown) {
      tally.feedDownSteps += 1;
      for (const v of venues)
        v.inject(
          ...Array.from({ length: 8 }, () => ({ op: "listEvents", kind: "outage" }) as const),
        );
    }
    const inFlight = waiting();
    const roll = rng.int(100);
    if (roll < 40) {
      const key = `k${String(keys.length)}`;
      const it = intent(key, {
        venueId: rng.pick(venues).venueId,
        side: rng.chance(0.7) ? "buy" : "sell",
        qty: BigInt(1 + rng.int(120)),
        limitPriceMicro: BigInt(250_000 + rng.int(50) * 10_000),
        tif: rng.chance(0.5) ? "IOC" : "GTC",
        validUntil: clock.now() + (rng.chance(0.9) ? 60_000 : 0),
      });
      keys.push(key);
      made.set(key, it);
      await call(it);
    } else if (roll < 55 && keys.length > 0) {
      const it = made.get(rng.pick(keys));
      if (it) await call(it);
    } else if (roll < 70 && keys.length > 0) await e.cancel(rng.pick(keys));
    else if (roll < 80) await e.reconcile();
    else if (roll < 90) randomBook(rng, rng.pick(venues));
    else if (roll < 96)
      // The process dies and a new one starts from the log alone.
      e = await executor(clock, venues, open(), {
        maxAttempts: 1 + rng.int(3),
        limits,
      });
    else if (roll < 98) await e.emergencyStop("random stop");
    const stuck = e.orders().filter((o) => o.mayStillLand && o.writtenOff === null);
    if (stuck.length > 0 && rng.chance(0.6)) clock.advance(2 * WINDOW + 1);
    if (keys.length > 0 && rng.chance(stuck.length > 0 ? 0.7 : 0.1)) {
      const key = stuck.length > 0 ? rng.pick(stuck).key : rng.pick(keys);
      const out = await e.writeOff({ key, reason: "stuck", operator: "ops" });
      if (out.done && !out.repeated) {
        tally.writeOffs += 1;
        writtenOff.add(key);
      }
    }
    tally.lateLandings += Math.max(0, inFlight - waiting());
    clock.advance(rng.int(500));
    // At no point, faults or not: more than one venue order per key, an overfill, or a fill beyond a limit.
    let openOrders = 0;
    let openNotional = 0n;
    let position = 0n;
    // What landed after it was written off may stand above a limit, by itself and no more.
    let extraOrders = 0;
    let extraNotional = 0n;
    let extraContracts = 0n;
    for (const v of venues) {
      const t = v.truth();
      const seen = new Set<string>();
      for (const o of t.orders) {
        assert.ok(
          !seen.has(o.clientOrderId),
          `seed ${String(seed)}: two orders under ${o.clientOrderId}`,
        );
        seen.add(o.clientOrderId);
        assert.ok(o.filledQty <= o.qty, `seed ${String(seed)}: overfill`);
        // The venue holds the order as first asked for, whatever the caller did to its object since.
        const want = made.get(o.clientOrderId);
        assert.ok(want && want.qty === o.qty && want.limitPriceMicro === o.limitPriceMicro);
        assert.ok(
          o.limitPriceMicro * o.qty <= limits.maxOrderNotionalMicro,
          `seed ${String(seed)}: an order above the order limit`,
        );
        if (writtenOff.has(o.clientOrderId)) {
          extraOrders += 1;
          extraNotional += o.limitPriceMicro * o.qty;
          extraContracts += o.qty;
        }
        if (o.status === "open") {
          openOrders += 1;
          openNotional += o.limitPriceMicro * (o.qty - o.filledQty);
        }
      }
      for (const f of t.fills) {
        const want = made.get(f.clientOrderId);
        assert.ok(want);
        assert.ok(
          f.side === "buy"
            ? f.priceMicro <= want.limitPriceMicro
            : f.priceMicro >= want.limitPriceMicro,
          `seed ${String(seed)}: limit breached`,
        );
      }
      position += t.positions[C] ?? 0n;
    }
    // Nor, at any point, the venues' true state above a limit — read from the venues, not from
    // the executor's own count, so a fill the executor has not read still counts.
    assert.ok(
      position <= limits.maxPositionContracts + extraContracts,
      `seed ${String(seed)} step ${String(i)}: position ${String(position)} above the limit`,
    );
    assert.ok(
      openOrders <= limits.maxOpenOrders + extraOrders,
      `seed ${String(seed)} step ${String(i)}: ${String(openOrders)} orders open, above the limit`,
    );
    assert.ok(
      openNotional <= limits.maxOpenNotionalMicro + extraNotional,
      `seed ${String(seed)} step ${String(i)}: open notional above the limit`,
    );
    for (const o of e.orders()) assert.ok(o.filledQty <= o.intent.qty);
    // The log is the record: no intent in it was rewritten through the caller's object.
    for (const x of await e.log.readAll())
      if (x.type === "intent") {
        const want = made.get(x.key);
        assert.ok(want && want.qty === x.intent.qty && x.intent.userEligible === true);
      }
  }
  // Every request still in flight arrives, and the venues answer again: after reconciling, local state is the venue's.
  for (const v of venues) {
    tally.lateLandings += v.truth().delayed;
    v.landDelayed();
    v.clearFaults();
  }
  const stopped = e.stopped;
  await e.reconcile();
  for (const r of await e.reconcile()) {
    assert.equal(r.complete, true);
    assert.equal(r.balanced, true, `seed ${String(seed)}: ${JSON.stringify(r.discrepancies)}`);
    // All that is left to report, on every pass: an order whose send timed out and that never reached
    // the venue, unless it was written off, and one that was written off and did reach it.
    const held = new Set(
      venues
        .find((v) => v.venueId === r.venueId)
        ?.truth()
        .orders.map((o) => o.clientOrderId),
    );
    const mine = e.orders().filter((o) => o.intent.venueId === r.venueId);
    assert.deepEqual(
      r.discrepancies.map((d) => [d.code, d.key]),
      [
        ...mine
          .filter((o) => o.mayStillLand && o.writtenOff === null)
          .map((o) => ["may_still_land", o.key]),
        ...mine
          .filter((o) => writtenOff.has(o.key) && held.has(o.key))
          .map((o) => ["landed_after_write_off", o.key]),
      ],
      `seed ${String(seed)}: ${JSON.stringify(r.discrepancies)}`,
    );
    for (const o of mine) if (o.mayStillLand) assert.ok(!held.has(o.key));
    for (const k of writtenOff) assert.ok(e.order(k)?.writtenOff, `seed ${String(seed)}: ${k}`);
    assert.deepEqual(r.corrected, []);
    assert.equal(r.newFills, 0);
  }
  await assertMatchesVenue(e, venues);
  if (stopped)
    for (const v of venues)
      assert.ok(
        v.truth().orders.every((o) => o.status !== "open"),
        `seed ${String(seed)}: an order is open after a stop`,
      );
  tally.orders = venues.reduce((a, v) => a + v.truth().orders.length, 0);
  tally.landedAfterWriteOff = venues.reduce(
    (a, v) => a + v.truth().orders.filter((o) => writtenOff.has(o.clientOrderId)).length,
    0,
  );
  tally.fills = venues.reduce((a, v) => a + v.truth().fills.length, 0);
  return tally;
}

export interface RaceTally {
  orders: number;
  /** Executors opened again: the one before was lost, or its process died. */
  reopened: number;
  /** Processes that died in the middle of a call. */
  died: number;
  /** Writes that failed, landed unconfirmed or landed late. */
  logFaults: number;
  /** Requests that had not reached the venue when the schedule ended. */
  late: number;
  writeOffs: number;
  stops: number;
}
export const noRaceTally = (): RaceTally => ({
  orders: 0,
  reopened: 0,
  died: 0,
  logFaults: 0,
  late: 0,
  writeOffs: 0,
  stops: 0,
});

/**
 * One random schedule of three executors on one log and one venue, with up to
 * three calls under way at once. The venue fails as in `scenario`; a write to
 * the log can fail, land unconfirmed, land later, or never return because the
 * process died; an executor is opened again in the middle of another's calls.
 * Checked at the venue throughout: one order per key and no limit passed
 * (but for orders written off that landed); and at the end, from the log
 * alone: no order forgotten, the venue's state, and nothing open after a stop.
 * @param opener given the schedule's clock, opens the log for one more executor
 */
export async function raceScenario(
  seed: number,
  opener: (clock: Clock) => () => ExecLogStore,
): Promise<RaceTally> {
  const rng = seededRng(seed);
  const clock = manualClock();
  const open = opener(clock);
  const where = `seed ${String(seed)}`;
  const tally = noRaceTally();
  const writes = rng.chance(0.5);
  const v = venue(clock, { uniqueClientOrderIds: rng.chance(0.6) });
  const limits = { ...LIMITS, maxOpenOrders: 3, maxPositionContracts: 30n };
  let faults = false;
  const late: (() => Promise<void>)[] = [];
  /** One process: its log, and when it dies. From then on none of its calls to the log returns. */
  const handle = (): { log: ExecLogStore; dead: Promise<void>; alive: () => boolean } => {
    const inner = open();
    let blind = 0;
    let alive = true;
    let die = (): void => undefined;
    const dead = new Promise<void>((done) => {
      die = done;
    });
    const attempt = async <T>(write: () => Promise<T>): Promise<T> => {
      const roll = faults ? rng.int(100) : 100;
      if (roll < 14) tally.logFaults += 1;
      if (roll < 4) throw new Error("the log failed before");
      if (roll < 6) {
        late.push(() =>
          write().then(
            () => undefined,
            () => undefined,
          ),
        );
        throw new Error("the log failed, and writes later");
      }
      const out = await write();
      if (roll < 11) {
        if (rng.chance(0.3)) blind = 2;
        throw new Error("the log failed after");
      }
      if (roll < 14) {
        tally.died += 1;
        alive = false;
        die();
        await new Promise<never>(() => undefined);
      }
      return out;
    };
    const log: ExecLogStore = {
      ...inner,
      append: (e, after, ticket) => attempt(() => inner.append(e, after, ticket)),
      appendStop: (e, ticket) => attempt(() => inner.appendStop(e, ticket)),
      placeOf: (ticket) =>
        blind-- > 0 ? Promise.reject(new Error("the log cannot say")) : inner.placeOf(ticket),
      wrote: (after, ticket) =>
        blind-- > 0 ? Promise.reject(new Error("the log cannot say")) : inner.wrote(after, ticket),
    };
    return { log, dead, alive: () => alive };
  };
  interface Process {
    readonly e: Executor;
    readonly dead: Promise<void>;
    readonly alive: () => boolean;
  }
  const start = async (): Promise<Process> => {
    const { log, dead, alive } = handle();
    const e = await executor(clock, [v], log, { limits, maxAttempts: 1 + rng.int(2) });
    return { e, dead, alive };
  };
  const es = [await start(), await start(), await start()];
  faults = true;
  const writtenOff = new Set<string>();
  const check = (): void => {
    const orders = v.truth().orders;
    const keys = new Set(orders.map((o) => o.clientOrderId));
    assert.equal(keys.size, orders.length, `${where}: two orders under one key`);
    const own = orders.filter((o) => !writtenOff.has(o.clientOrderId));
    assert.ok(
      own.filter((o) => o.status === "open").length <= limits.maxOpenOrders,
      `${where}: orders open beyond the limit`,
    );
    assert.ok(
      own.reduce((a, o) => a + (o.status === "open" ? o.qty : o.filledQty), 0n) <=
        limits.maxPositionContracts,
      `${where}: position beyond the limit`,
    );
  };
  /** One call by one of the processes, opened again first if it died, was lost, or at random. */
  const call = async (n: number): Promise<void> => {
    if (!es[n].alive() || es[n].e.lost || rng.chance(0.08)) {
      es[n] = await start();
      tally.reopened += 1;
    }
    const { e, dead } = es[n];
    // A call whose process dies never returns.
    await Promise.race([work(e), dead]);
  };
  const work = async (e: Executor): Promise<void> => {
    const key = `k${String(rng.int(8))}`;
    const roll = rng.int(100);
    if (roll < 55)
      await e.submit(intent(key, { tif: "GTC", limitPriceMicro: 300_000n, validUntil: T0 + 1e9 }));
    else if (roll < 65) await e.cancel(key);
    else if (roll < 73) await e.reconcile();
    else if (roll < 90 && writes) {
      const stuck = e.orders().filter((o) => o.mayStillLand && o.writtenOff === null);
      if (stuck.length > 0 && rng.chance(0.5)) clock.advance(2 * WINDOW + 1);
      const it = stuck.length > 0 ? rng.pick(stuck).key : key;
      // In the log even if this call is never told so: read back from there.
      await e.writeOff({ key: it, reason: "stuck", operator: "ops" });
    } else if (roll < 97) v.setBook(C, [], lv([rng.chance(0.5) ? 290_000 : 420_000, 7]));
    else if (roll === 99) {
      tally.stops += 1;
      await e.emergencyStop("halt");
    }
  };
  const expected = /the log |order log/;
  for (let i = 0; i < 25; i++) {
    if (rng.chance(0.6)) v.inject(randomFault(rng));
    if (rng.chance(0.3)) v.inject({ op: "submit", kind: "delayed_apply", afterCalls: 1_000 });
    // Requests on their way while a later attempt of the same order is known not to have been sent.
    if (rng.chance(0.3)) v.inject({ op: "submit", kind: "outage" });
    if (rng.chance(0.2)) clock.advance(rng.int(4_000));
    if (rng.chance(0.2)) void late.shift()?.();
    const calls = [0, 1, 2].filter((n) => n === 0 || rng.chance(0.5)).map(() => call(rng.int(3)));
    for (const r of await Promise.allSettled(calls))
      if (r.status === "rejected") assert.match(String(r.reason), expected, where);
    for (const e of await open().readAll()) if (e.type === "written_off") writtenOff.add(e.key);
    check();
  }
  tally.late = v.truth().delayed;
  // Every request that lands only now was still counted, or an operator had given it up: none was forgotten.
  const before = new Set(v.truth().orders.map((o) => o.clientOrderId));
  const counted = fold(await open().readAll()).orders;
  v.landDelayed();
  for (const { clientOrderId: key } of v.truth().orders) {
    const o = counted.get(key);
    assert.ok(
      before.has(key) || (o !== undefined && (maybeLive(o) || o.writtenOff !== null)),
      `${where}: ${key} could still land and was not counted`,
    );
  }
  check();
  faults = false;
  v.clearFaults();
  for (const l of late) await l();
  const last = (await start()).e;
  await last.reconcile();
  await last.reconcile();
  for (const r of await last.reconcile()) {
    assert.equal(r.balanced, true, `${where}: ${JSON.stringify(r.discrepancies)}`);
    for (const o of v.truth().orders)
      if (writtenOff.has(o.clientOrderId))
        assert.ok(
          r.discrepancies.some(
            (d) => d.code === "landed_after_write_off" && d.key === o.clientOrderId,
          ),
          `${where}: ${o.clientOrderId} landed after its write-off and is not reported`,
        );
  }
  await assertMatchesVenue(last, [v]);
  const events = await open().readAll();
  assert.deepEqual(last.state(), fold(events), where);
  for (const key of writtenOff) {
    const mine = events.filter((e) => "key" in e && e.key === key);
    const at = mine.findIndex((e) => e.type === "written_off");
    const tried = mine.findLastIndex((e) => e.type === "attempt");
    assert.ok(tried < at, `${where}: ${key} was sent after its write-off`);
    assert.ok(mine[at].at - mine[tried].at > 2 * WINDOW, `${where}: ${key} written off early`);
  }
  if (last.stopped)
    assert.ok(
      v.truth().orders.every((o) => o.status !== "open"),
      `${where}: an order is open after a stop`,
    );
  tally.orders = v.truth().orders.length;
  tally.writeOffs = writtenOff.size;
  return tally;
}
