import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { num } from "../pnl/dec.ts";
import { A1, call, trade } from "./attribution-fake.ts";
import { clvOf, marketMove } from "./clv.ts";
import { attribute, PART_NAMES, sums, total, type Attribution } from "./identity.ts";

const shown = (a: Attribution) =>
  Object.fromEntries(
    [...PART_NAMES, "realized"].map((k) => [k, num(a[k as keyof Attribution] as bigint)]),
  );

void describe("the attribution identity, by hand (Task 025)", () => {
  void it("a sale: expected edge, luck, execution and fees sum exactly to realized P&L", () => {
    const a = attribute(A1);
    // expected 0.04 × 100 = 4. Predicted execution (0.50 − 0.48) × 100 = 2, actual 2 → 0.
    // Predicted fees (0.512 − 0.50) × 100 = 1.2, actual 0.9 → +0.3. Luck: 22 − 4 − 1.2 − 2 = 14.8
    assert.deepEqual(shown(a), {
      expectedEdge: 4,
      timing: 0,
      luck: 14.8,
      execution: 0,
      fees: 0.3,
      settlement: 0,
      unattributed: 0,
      realized: 19.1,
    });
    assert.ok(sums(a));
    assert.equal(a.basis, "call 7");
  });
  void it("a worse fill than predicted shows as execution; a loss with a sound edge is luck", () => {
    // filled 3 above the decision mid where 2 was predicted: execution −1
    const worse = attribute(trade({ q: 100, proceeds: 70, cost: 51, fees: 1.2, execution: 3 }));
    assert.deepEqual(
      [num(worse.execution), num(worse.fees), num(worse.luck), num(worse.realized)],
      [-1, 0, 14.8, 17.8],
    );
    // the same entry settled at 0: trading result 0 − (50 − 2) = −48; luck −48 − 4 − 1.2 − 2 = −55.2
    const lost = attribute(
      trade({ q: 100, proceeds: 0, cost: 50, fees: 1.2, execution: 2 }, { kind: "settlement" }),
    );
    assert.deepEqual(
      [num(lost.expectedEdge), num(lost.luck), num(lost.settlement), num(lost.realized)],
      [4, -55.2, 0, -51.2],
    );
    assert.ok(sums(worse) && sums(lost));
  });
  void it("timing: a trade entered at a Wait's trigger carries the change in EV since the original decision", () => {
    const waited = attribute({
      ...A1,
      entry: call({ kind: "reassessment", netEvPerContract: 0.06 }),
      wait: call({ callId: 6, call: "Wait", netEvPerContract: 0.04 }),
    });
    // expected edge 4 at the original decision, timing (0.06 − 0.04) × 100 = 2, luck 22 − 6 − 1.2 − 2 = 12.8
    assert.deepEqual(
      [num(waited.expectedEdge), num(waited.timing), num(waited.luck), num(waited.realized)],
      [4, 2, 12.8, 19.1],
    );
    assert.ok(sums(waited));
  });
  void it("ties and voids are settlement, not luck", () => {
    // a tie pays 0.5: proceeds 50; trading 50 − 48 = 2; outcome 2 − 4 − 1.2 − 2 = −5.2
    const tie = attribute(
      trade({ q: 100, proceeds: 50, cost: 50, fees: 1.2, execution: 2 }, { kind: "settlement" }),
    );
    assert.deepEqual([num(tie.luck), num(tie.settlement), num(tie.realized)], [0, -5.2, -1.2]);
    const voided = attribute(
      trade({ q: 100, proceeds: 50, cost: 50, fees: 1.2, execution: 2 }, { kind: "void" }),
    );
    assert.deepEqual([num(voided.luck), num(voided.settlement)], [0, -5.2]);
    assert.ok(sums(tie) && sums(voided));
  });
  void it("a trade opened outside Mantua is unattributed, not forced into a part; its fees are still fees", () => {
    const outside = attribute(
      trade({ q: 100, proceeds: 70, cost: 50, fees: 0.5, execution: 0 }, { entry: null }),
    );
    assert.deepEqual(shown(outside), {
      expectedEdge: 0,
      timing: 0,
      luck: 0,
      execution: 0,
      fees: -0.5,
      settlement: 0,
      unattributed: 20,
      realized: 19.5,
    });
    assert.match(outside.basis, /unattributed/);
    assert.ok(sums(outside));
  });
  void it("summed over trades, the parts still sum exactly, at 1¢ and 99¢ and odd quantities", () => {
    const many = [
      A1,
      trade(
        { q: 333, proceeds: 329.67, cost: 3.33, fees: 0.000333, execution: 0.333 },
        {
          entry: call({
            averagePrice: 0.01,
            effectivePrice: 0.0101,
            mid: 0.009,
            netEvPerContract: 0.003,
          }),
        },
      ),
      trade(
        { q: 7, proceeds: 0, cost: 6.93, fees: 0.0035, execution: 0.07 },
        {
          kind: "settlement",
          entry: call({
            averagePrice: 0.99,
            effectivePrice: 0.9905,
            mid: 0.98,
            netEvPerContract: 0.001,
          }),
        },
      ),
      trade({ q: 10, proceeds: 5, cost: 4, fees: 0.1, execution: 0 }, { entry: null }),
    ];
    for (const t of many) assert.ok(sums(attribute(t)), t.id);
    const all = total(many.map(attribute));
    assert.ok(sums(all));
    assert.equal(
      all.realized,
      many.reduce((s, t) => s + t.parts.total, 0n),
    );
  });
});

void describe("closing line value and market move (Task 025)", () => {
  void it("CLV against the venue's close and the closing consensus; unavailable with a reason", () => {
    assert.deepEqual(clvOf(A1), { entry: 0.5, venue: 0.05, consensus: 0.04, unavailable: null });
    assert.deepEqual(clvOf({ ...A1, closingPrice: null, closingConsensus: null }), {
      entry: 0.5,
      venue: null,
      consensus: null,
      unavailable: "no closing price on this contract",
    });
    assert.equal(clvOf({ ...A1, entry: null }).unavailable, "no entry price: no linked call");
    assert.deepEqual([marketMove(0.48, 0.55), marketMove(null, 0.5)], [0.07, null]);
  });
});
