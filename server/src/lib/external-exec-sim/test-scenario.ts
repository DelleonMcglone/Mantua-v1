/**
 * The random failure schedules of the property tests, over any order log:
 * `property.test.ts` runs them on the memory log and `order-log-db.test.ts`
 * on the database's. Used only by tests.
 */

import assert from "node:assert/strict";
import type { Executor } from "./executor.ts";
import type { ExecLogStore } from "./order-log.ts";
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
 * @param open the log, opened again each time the process "restarts"
 */
export async function scenario(seed: number, open: () => ExecLogStore): Promise<Tally> {
  const rng = seededRng(seed);
  const clock = manualClock();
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
