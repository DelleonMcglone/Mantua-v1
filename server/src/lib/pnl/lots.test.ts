import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reversal } from "../ledger/events.ts";
import { buy, ev, fee, sell } from "../ledger/ledger-fake.ts";
import { allocate, micro, mul, num, quo, sum, text } from "./dec.ts";
import { effective, lotsAt } from "./lots.ts";

const END = Date.parse("2030-01-01T00:00:00Z");
const n = (m: bigint): number => num(m);

void describe("exact decimal money (Task 023)", () => {
  void it("sums that binary floating point gets wrong are exact", () => {
    assert.notEqual(0.1 + 0.2, 0.3);
    assert.equal(micro(0.1) + micro(0.2), micro(0.3));
    assert.equal(text(sum([micro(0.1), micro(0.2), micro(-0.3)])), "0.000000");
    assert.equal(text(micro("1234.5")), "1234.500000");
    assert.equal(text(micro(-0.000001)), "-0.000001");
    assert.throws(() => micro("12,5"), /not a decimal amount/);
  });
  void it("products and quotients round to the millionth, half away from zero", () => {
    // 0.333333 × 3 = 0.999999; 1 ÷ 3 = 0.333333; 2 ÷ 3 = 0.666667; −2 ÷ 3 = −0.666667
    assert.deepEqual(
      [
        mul(micro(0.333333), micro(3)),
        quo(micro(1), micro(3)),
        quo(micro(2), micro(3)),
        quo(micro(-2), micro(3)),
      ].map(text),
      ["0.999999", "0.333333", "0.666667", "-0.666667"],
    );
    // 0.0000005 rounds away from zero
    assert.equal(text(mul(micro(0.000001), micro(0.5))), "0.000001");
  });
  void it("a split always adds up to the total exactly", () => {
    // 1.00 across three equal parts: 0.333334 + 0.333333 + 0.333333
    const parts = allocate(micro(1), [1n, 1n, 1n]);
    assert.deepEqual(parts.map(text), ["0.333334", "0.333333", "0.333333"]);
    assert.equal(sum(parts), micro(1));
    for (const [total, weights] of [
      [0.5, [60, 90]],
      [-0.2, [7, 13, 1]],
      [80.5, [60, 90]],
      [0.000001, [1, 1]],
      [5, [0, 0]],
    ] as const) {
      const got = allocate(
        micro(total),
        weights.map((w) => micro(w)),
      );
      assert.equal(sum(got), micro(total), String(total));
    }
  });
});

void describe("lot accounting by hand (Task 023)", () => {
  // buy 100 @ 0.50 (fee 0.50), buy 50 @ 0.60 (fee 0.30), sell 120 @ 0.70 (fee 0.24), settle the last 30 at 1
  const b1 = buy("c1", 100, 0.5);
  const f1 = fee("c1", "buy", -0.5);
  const b2 = buy("c1", 50, 0.6);
  const f2 = fee("c1", "buy", -0.3);
  const s1 = sell("c1", 120, 0.7);
  const f3 = fee("c1", "sell", -0.24);
  const paid = ev({ type: "settlement", contractId: "c1", quantity: 30, amount: 30 });
  const all = [b1, f1, b2, f2, s1, f3, paid];
  void it("FIFO: a partial close takes the oldest lot first, with each lot's own fees", () => {
    const r = lotsAt([b1, f1, b2, f2, s1, f3], END, "fifo");
    // the sell takes all 100 of lot 1 (cost 50, fee 0.5) and 20 of lot 2 (cost 12, fee 0.12)
    const c = r.closes.at(0);
    assert.ok(c);
    assert.deepEqual(
      c.lots.map((l) => [l.openedBy, n(l.quantity), n(l.cost), n(l.fees)]),
      [
        [b1.id, 100, 50, 0.5],
        [b2.id, 20, 12, 0.12],
      ],
    );
    assert.deepEqual(
      [n(c.proceeds), n(c.cost), n(c.feesOpen), n(c.feesClose), c.method, c.eventIds],
      [84, 62, 0.62, 0.24, "fifo", [s1.id, f3.id]],
    );
    // 30 of lot 2 remain: cost 18, fee 0.18
    assert.deepEqual(
      r.lots.map((l) => [l.openedBy, n(l.quantity), n(l.cost), n(l.fees)]),
      [[b2.id, 30, 18, 0.18]],
    );
  });
  void it("average cost: one pooled lot, and a close takes its share", () => {
    const r = lotsAt([b1, f1, b2, f2, s1, f3], END, "average");
    // pool: 150 contracts, cost 80, fees 0.8; the sell takes 120/150: cost 64, fees 0.64
    const c = r.closes.at(0);
    assert.ok(c);
    assert.deepEqual([n(c.cost), n(c.feesOpen), c.method, c.lots.length], [64, 0.64, "average", 1]);
    assert.deepEqual(
      r.lots.map((l) => [n(l.quantity), n(l.cost), n(l.fees), l.eventIds]),
      [[30, 16, 0.16, [b1.id, f1.id, b2.id, f2.id]]],
    );
  });
  void it("the two methods differ on a partial close and agree once everything is closed", () => {
    const total = (m: "fifo" | "average") =>
      lotsAt(all, END, m).closes.reduce(
        (a, c) => a + c.proceeds - c.cost - c.feesOpen - c.feesClose,
        0n,
      );
    // 84 + 30 − 80 − 0.8 − 0.24 = 32.96 either way
    assert.deepEqual([n(total("fifo")), n(total("average"))], [32.96, 32.96]);
    const first = (m: "fifo" | "average") => lotsAt(all, END, m).closes.at(0);
    assert.notEqual(first("fifo")?.cost, first("average")?.cost);
    assert.deepEqual(
      lotsAt(all, END, "fifo").closes.map((c) => c.kind),
      ["close", "settlement"],
    );
    assert.equal(lotsAt(all, END, "fifo").lots.length, 0);
  });
  void it("as of a past time, only the events up to then; nothing is lost in a split of odd amounts", () => {
    assert.deepEqual(
      lotsAt(all, b2.venueTime, "fifo").lots.map((l) => n(l.quantity)),
      [100, 50],
    );
    assert.equal(lotsAt(all, b1.venueTime - 1, "fifo").lots.length, 0);
    // 3 contracts for 1.00 with a fee of 0.01, closed one at a time: the three costs add up to 1.00
    const odd = [
      buy("c2", 3, 1 / 3, { amount: -1 }),
      fee("c2", "buy", -0.01),
      sell("c2", 1, 0.5),
      sell("c2", 1, 0.5),
      sell("c2", 1, 0.5),
    ];
    const closes = lotsAt(odd, END, "fifo").closes;
    assert.deepEqual(
      [n(sum(closes.map((c) => c.cost))), n(sum(closes.map((c) => c.feesOpen)))],
      [1, 0.01],
    );
    assert.deepEqual(
      closes.map((c) => text(c.cost)),
      ["0.333333", "0.333334", "0.333333"],
    );
  });
  void it("a void closes at the refund; a later fee refund lowers the fees; a reversed event counts for nothing", () => {
    const b = buy("c3", 10, 0.4);
    const f = fee("c3", "buy", -0.1);
    const half = sell("c3", 4, 0.5);
    const voided = ev({ type: "refund", contractId: "c3", quantity: 6, amount: 2.4 });
    const feeBack = ev({ type: "refund", contractId: "c3", amount: 0.06 });
    const r = lotsAt([b, f, half, voided, feeBack], END, "fifo");
    // the void: refund 2.4 against cost 2.4 and fees 0.06, then 0.06 of fees refunded
    assert.deepEqual(
      r.closes.map((c) => [c.kind, n(c.proceeds), n(c.cost), n(c.feesOpen), n(c.feesClose)]),
      [
        ["close", 2, 1.6, 0.04, 0],
        ["void", 2.4, 2.4, 0.06, -0.06],
      ],
    );
    const dup = buy("c4", 5, 0.5);
    const undo = { ...ev({ type: "fill", amount: 0 }), ...reversal(dup, "entered twice") };
    assert.deepEqual(effective([buy("c4", 5, 0.5), dup, undo], END).length, 1);
    // before the correction is recorded in time, the duplicate still stands
    assert.equal(effective([dup, { ...undo, venueTime: END + 1 }], END).length, 1);
    assert.equal(lotsAt([buy("c5", 1, 0.5), sell("c5", 2, 0.5)], END, "fifo").short, true);
  });
});
