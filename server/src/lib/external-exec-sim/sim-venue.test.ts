import { test } from "node:test";
import assert from "node:assert/strict";
import { fillFee } from "../costs/fees.ts";
import { isSimulatedVenue } from "./sim-venue.ts";
import { C, lv, manualClock, sportsFees, START_CASH, USD, venue } from "./test-kit.ts";
import type { OrderRequest, VenueExecutionAdapter } from "./types.ts";
import { fromMicro } from "./units.ts";

const buy = (id: string, qty: number, limit: number, tif: "IOC" | "GTC" = "IOC"): OrderRequest => ({
  clientOrderId: id,
  contractId: C,
  side: "buy",
  qty: BigInt(qty),
  limitPriceMicro: BigInt(limit),
  tif,
});
const feeOf = (qty: number, price: bigint, t: "taker" | "maker" = "taker"): bigint =>
  BigInt(Math.round(fillFee(sportsFees(), qty, fromMicro(price), t) * 1e6));

void test("a buy walks the asks up to its limit; cash and position move by exactly notional + the costs module's fee", async () => {
  const v = venue(manualClock());
  const r = await v.submitOrder(buy("k1", 150, 450_000));
  assert.ok(r.ok);
  assert.equal(r.value.order.status, "filled");
  const t = v.truth();
  assert.deepEqual(
    t.fills.map((f) => [f.priceMicro, f.qty, f.feeMicro]),
    [
      [420_000n, 100n, feeOf(100, 420_000n)],
      [450_000n, 50n, feeOf(50, 450_000n)],
    ],
  );
  // 100 × 0.42 + 50 × 0.45 = 64.5; fees 100 × 0.05 × 0.42 × 0.58 = 1.218, 50 × 0.05 × 0.45 × 0.55 = 0.61875
  assert.equal(t.cashMicro, START_CASH - 64_500_000n - 1_218_000n - 618_750n);
  assert.deepEqual(t.positions, { [C]: 150n });
});

void test("the limit is never crossed: an IOC remainder is cancelled, not filled at a worse price", async () => {
  const v = venue(manualClock());
  const r = await v.submitOrder(buy("k1", 150, 430_000));
  assert.ok(r.ok);
  assert.equal(r.value.order.status, "cancelled");
  assert.equal(r.value.order.filledQty, 100n);
  assert.ok(v.truth().fills.every((f) => f.priceMicro <= 430_000n));
});

void test("a GTC remainder rests, reserves its cash, and fills at its own limit as a maker when the book crosses it", async () => {
  const v = venue(manualClock());
  const r = await v.submitOrder(buy("k1", 150, 430_000, "GTC"));
  assert.ok(r.ok);
  assert.equal(r.value.order.status, "open");
  const b = await v.getBalances();
  assert.ok(b.ok);
  assert.equal(b.value.reservedCashMicro, 50n * 430_000n);
  v.setBook(C, lv([400_000, 100]), lv([425_000, 30]));
  const fills = v.truth().fills;
  assert.equal(fills.length, 2);
  assert.deepEqual(
    [fills[1]?.priceMicro, fills[1]?.qty, fills[1]?.liquidity, fills[1]?.feeMicro],
    [430_000n, 30n, "maker", feeOf(30, 430_000n, "maker")],
  );
  assert.equal(v.truth().orders[0]?.status, "open");
  assert.equal(v.truth().orders[0]?.filledQty, 130n);
});

void test("outage: the request is refused and nothing was processed", async () => {
  const v = venue(manualClock());
  v.inject({ op: "submit", kind: "outage" });
  const r = await v.submitOrder(buy("k1", 10, 450_000));
  assert.deepEqual([r.ok, r.ok ? null : r.error], [false, "outage"]);
  assert.equal(v.truth().orders.length, 0);
});

void test("timeout: the caller sees the same answer whether or not the venue accepted the order", async () => {
  const applied = venue(manualClock());
  applied.inject({ op: "submit", kind: "timeout", applied: true });
  const dropped = venue(manualClock());
  dropped.inject({ op: "submit", kind: "timeout", applied: false });
  const a = await applied.submitOrder(buy("k1", 10, 450_000));
  const d = await dropped.submitOrder(buy("k1", 10, 450_000));
  assert.deepEqual(a, d);
  assert.equal(a.ok, false);
  assert.equal(applied.truth().orders.length, 1);
  assert.equal(dropped.truth().orders.length, 0);
});

void test("duplicate acknowledgement: the feed carries the ack and the fill report twice under the same ids", async () => {
  const v = venue(manualClock());
  v.inject({ op: "submit", kind: "duplicate_ack" });
  await v.submitOrder(buy("k1", 10, 450_000));
  const ev = await v.listEvents(0);
  assert.ok(ev.ok);
  assert.deepEqual(
    ev.value.map((e) => e.type),
    ["ack", "ack", "fill", "fill"],
  );
  const ids = ev.value.flatMap((e) => (e.type === "fill" ? [e.fill.fillId] : []));
  assert.equal(new Set(ids).size, 1);
  assert.equal(v.truth().fills.length, 1);
  assert.equal(new Set(ev.value.map((e) => e.seq)).size, 4);
});

void test("partial fill: the venue fills less than the book could", async () => {
  const v = venue(manualClock());
  v.inject({ op: "submit", kind: "partial_fill", maxQty: 7n });
  const r = await v.submitOrder(buy("k1", 50, 450_000));
  assert.ok(r.ok);
  assert.deepEqual([r.value.order.status, r.value.order.filledQty], ["cancelled", 7n]);
});

void test("late fill after a cancel request: the cancel answer does not show the fill the venue made first", async () => {
  const v = venue(manualClock());
  await v.submitOrder(buy("k1", 50, 410_000, "GTC"));
  v.inject({ op: "cancel", kind: "late_fill", qty: 20n });
  const r = await v.withdrawOrder("k1");
  assert.ok(r.ok);
  assert.deepEqual([r.value.status, r.value.order?.filledQty], ["cancelled", 0n]);
  const o = v.truth().orders.at(0);
  assert.deepEqual([o?.status, o?.filledQty], ["cancelled", 20n]);
  assert.equal(v.truth().positions[C], 20n);
});

void test("rejections: scripted, unfunded, uncovered, unknown contract, invalid price", async () => {
  const v = venue(manualClock(), { cash: 10n * USD });
  v.inject({ op: "submit", kind: "reject", reason: "venue_says_no" });
  const reasons: (string | null)[] = [];
  for (const req of [
    buy("k1", 10, 450_000),
    buy("k2", 100, 450_000),
    { ...buy("k3", 5, 390_000), side: "sell" as const },
    { ...buy("k4", 5, 450_000), contractId: "nope" },
    buy("k5", 5, 1_000_000),
  ]) {
    const r = await v.submitOrder(req);
    assert.ok(r.ok);
    assert.equal(r.value.order.status, "rejected");
    reasons.push(r.value.order.rejectReason);
  }
  assert.deepEqual(reasons, [
    "venue_says_no",
    "insufficient_funds",
    "insufficient_position",
    "unknown_contract",
    "invalid_order",
  ]);
  assert.equal(v.truth().fills.length, 0);
  assert.equal(v.truth().cashMicro, 10n * USD);
});

void test("stale quote: old, already expired, and showing the previous book", async () => {
  const clock = manualClock();
  const v = venue(clock);
  v.setBook(C, lv([300_000, 10]), lv([600_000, 10]));
  v.inject({ op: "quote", kind: "stale_quote", ageMs: 60_000 });
  const stale = await v.getQuote(C);
  const fresh = await v.getQuote(C);
  assert.ok(stale.ok && fresh.ok);
  assert.equal(stale.value.quotedAt, clock.now() - 60_000);
  assert.ok(stale.value.expiresAt <= clock.now());
  assert.equal(stale.value.asks[0]?.priceMicro, 420_000n);
  assert.equal(fresh.value.asks[0]?.priceMicro, 600_000n);
  assert.equal(fresh.value.expiresAt, clock.now() + 5_000);
});

void test("a repeated client order id returns the first order; with uniqueness off the venue would take a second", async () => {
  const strict = venue(manualClock());
  await strict.submitOrder(buy("k1", 10, 450_000));
  const again = await strict.submitOrder(buy("k1", 10, 450_000));
  assert.ok(again.ok);
  assert.equal(again.value.duplicate, true);
  assert.equal(strict.truth().orders.length, 1);
  const loose = venue(manualClock(), { uniqueClientOrderIds: false });
  await loose.submitOrder(buy("k1", 10, 450_000));
  await loose.submitOrder(buy("k1", 10, 450_000));
  assert.equal(loose.truth().orders.length, 2);
});

void test("read faults and held answers: reads fail without changing anything", async () => {
  const v = venue(manualClock());
  v.inject(
    { op: "balances", kind: "outage" },
    { op: "findOrders", kind: "timeout", applied: false },
  );
  assert.equal((await v.getBalances()).ok, false);
  assert.equal((await v.findOrders("k1")).ok, false);
  assert.equal((await v.getBalances()).ok, true);
  const release = v.holdNext("listOpenOrders");
  let done = false;
  const p = v.listOpenOrders().then(() => {
    done = true;
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(done, false);
  release();
  await p;
  assert.equal(done, true);
});

void test("only a venue made by createSimulatedVenue is recognised; a look-alike object is not", () => {
  const v = venue(manualClock());
  assert.equal(isSimulatedVenue(v), true);
  const lookalike: VenueExecutionAdapter = {
    mode: "simulation",
    venueId: "fake",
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
  assert.equal(isSimulatedVenue(lookalike), false);
});
