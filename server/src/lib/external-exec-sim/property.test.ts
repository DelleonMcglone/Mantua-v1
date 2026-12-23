import { test } from "node:test";
import assert from "node:assert/strict";
import type { Executor } from "./executor.ts";
import { memoryLog } from "./order-log.ts";
import { seededRng, type Rng } from "./rng.ts";
import type { Fault, SimOp, SimulatedVenue } from "./sim-venue.ts";
import { assertMatchesVenue, C, executor, intent, lv, manualClock, T0, venue } from "./test-kit.ts";

const OPS: readonly SimOp[] = [
  "submit",
  "cancel",
  "findOrders",
  "listOpenOrders",
  "listEvents",
  "balances",
];

function randomFault(rng: Rng): Fault {
  const op = rng.pick(OPS);
  const roll = rng.int(10);
  if (roll < 2) return { op, kind: "pass" };
  if (roll < 4) return { op, kind: "outage" };
  if (roll < 7) return { op, kind: "timeout", applied: rng.chance(0.5) };
  if (op === "submit") {
    const k = rng.int(3);
    if (k === 0) return { op, kind: "duplicate_ack" };
    if (k === 1) return { op, kind: "partial_fill", maxQty: BigInt(rng.int(40)) };
    return { op, kind: "reject", reason: "scripted" };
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

/** One random schedule of orders, cancels, faults, book moves, restarts and (sometimes) a stop. */
async function scenario(seed: number): Promise<{ orders: number; fills: number; faults: number }> {
  const rng = seededRng(seed);
  const clock = manualClock();
  const venues = [
    venue(clock, { venueId: "sim-a", startingPositions: { [C]: 300n } }),
    venue(clock, {
      venueId: "sim-b",
      uniqueClientOrderIds: false,
      startingPositions: { [C]: 300n },
    }),
  ];
  const log = memoryLog();
  let e: Executor = await executor(clock, venues, log, { maxAttempts: 1 + rng.int(3) });
  const keys: string[] = [];
  const made = new Map<string, ReturnType<typeof intent>>();
  let faults = 0;
  const steps = 25 + rng.int(25);
  for (let i = 0; i < steps; i++) {
    for (const v of venues)
      if (rng.chance(0.45)) {
        const n = 1 + rng.int(3);
        for (let k = 0; k < n; k++) v.inject(randomFault(rng));
        faults += n;
      }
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
      await e.submit(it);
    } else if (roll < 55 && keys.length > 0) {
      const it = made.get(rng.pick(keys));
      if (it) await e.submit(it);
    } else if (roll < 70 && keys.length > 0) await e.cancel(rng.pick(keys));
    else if (roll < 80) await e.reconcile();
    else if (roll < 90) randomBook(rng, rng.pick(venues));
    else if (roll < 96)
      // The process dies and a new one starts from the log alone.
      e = await executor(clock, venues, memoryLog(e.log.readAll()), {
        maxAttempts: 1 + rng.int(3),
      });
    else if (roll < 98) await e.emergencyStop("random stop");
    clock.advance(rng.int(500));
    // At no point, faults or not: more than one venue order per key, an overfill, or a fill beyond a limit.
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
        const want = made.get(o.clientOrderId);
        assert.ok(want && want.qty === o.qty && want.limitPriceMicro === o.limitPriceMicro);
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
    }
    for (const o of e.orders()) assert.ok(o.filledQty <= o.intent.qty);
  }
  // The venues answer again: after reconciling, local state is the venue's.
  for (const v of venues) v.clearFaults();
  const stopped = e.stopped;
  await e.reconcile();
  for (const r of await e.reconcile()) {
    assert.equal(r.complete, true);
    assert.equal(r.balanced, true, `seed ${String(seed)}: ${JSON.stringify(r.discrepancies)}`);
    assert.deepEqual(r.discrepancies, [], `seed ${String(seed)}`);
    assert.deepEqual(r.corrected, []);
    assert.equal(r.newFills, 0);
  }
  assertMatchesVenue(e, venues);
  if (stopped)
    for (const v of venues)
      assert.ok(
        v.truth().orders.every((o) => o.status !== "open"),
        `seed ${String(seed)}: an order is open after a stop`,
      );
  return {
    orders: venues.reduce((a, v) => a + v.truth().orders.length, 0),
    fills: venues.reduce((a, v) => a + v.truth().fills.length, 0),
    faults,
  };
}

void test("400 seeded failure schedules: one venue order per key, no overfill, no limit breach, and local state equals the venue's after reconcile", async () => {
  let orders = 0;
  let fills = 0;
  let faults = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = await scenario(seed);
    orders += r.orders;
    fills += r.fills;
    faults += r.faults;
  }
  // The schedules must actually exercise the system, not pass vacuously.
  assert.ok(orders > 2_000, `only ${String(orders)} venue orders`);
  assert.ok(fills > 1_000, `only ${String(fills)} fills`);
  assert.ok(faults > 5_000, `only ${String(faults)} faults`);
});

void test("a schedule is reproducible: the same seed gives the same log", async () => {
  const run = async (): Promise<string> => {
    const rng = seededRng(7);
    const clock = manualClock(T0);
    const v = venue(clock, { uniqueClientOrderIds: false });
    const e = await executor(clock, [v]);
    for (let i = 0; i < 20; i++) {
      v.inject(randomFault(rng));
      await e.submit(intent(`k${String(i)}`, { qty: BigInt(1 + rng.int(30)) }));
      clock.advance(rng.int(100));
    }
    await e.reconcile();
    return JSON.stringify(e.log.readAll(), (_k, x: unknown) =>
      typeof x === "bigint" ? `${String(x)}n` : x,
    );
  };
  assert.equal(await run(), await run());
});
