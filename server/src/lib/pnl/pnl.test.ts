import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reversal } from "../ledger/events.ts";
import { buy, ev, fee, HOUR, LIVE, PAPER, sell, T0 } from "../ledger/ledger-fake.ts";
import { markKey } from "../ledger/mark.ts";
import { accountPnl } from "./account-pnl.ts";
import { micro, num } from "./dec.ts";
import { dollarView } from "./dollars.ts";
import { adds, shown, type Parts } from "./parts.ts";
import { b1, b2, END, EVENTS, f1, input, mark, MARKS } from "./pnl-fake.ts";
import { periodPnl } from "./tie-out.ts";

const view = (p: Parts | null) => (p ? shown(p) : null);
const c1 = (over = {}) => accountPnl(input(over)).positions.find((p) => p.contractId === "c1")?.pnl;

void describe("realized, unrealized and pending P&L by hand (Task 023)", () => {
  void it("a sale: proceeds − the cost of the lots closed − fees on both sides, with the execution cost of a linked trade", () => {
    // 40 sold at 0.70 = 28; cost 20; buy fee 0.20 + sell fee 0.20; the fill cost 20 against a decision mid of 0.48 × 40 = 19.2
    assert.deepEqual(view(c1()?.realized.closes ?? null), {
      tradingResult: 8.8,
      fees: 0.4,
      executionCost: 0.8,
      total: 7.6,
    });
    const e = c1()?.realizedEvents.at(0);
    assert.deepEqual(
      [e?.kind, e?.method, e?.eventIds, e?.lots.map((l) => [l.openedBy, num(l.quantity)])],
      ["close", "fifo", [EVENTS[3]?.id, EVENTS[4]?.id], [[b1.id, 40]]],
    );
    // an unlinked trade has no execution cost: the whole result is trading result
    const plain = accountPnl(input({ decisionMid: new Map() })).positions.at(0)?.pnl;
    assert.deepEqual(view(plain?.realized.closes ?? null), {
      tradingResult: 8,
      fees: 0.4,
      executionCost: 0,
      total: 7.6,
    });
  });
  void it("unrealized on exit marks (the default) and on mid marks beside it", () => {
    // 60 held: cost 30, fee 0.30, execution 30 − 28.8 = 1.2. Exit 41.4 after a 0.60 fee; mid value 43.2
    assert.deepEqual(view(c1()?.unrealized.exit ?? null), {
      tradingResult: 13.2,
      fees: 0.9,
      executionCost: 1.2,
      total: 11.1,
    });
    assert.deepEqual(view(c1()?.unrealized.mid ?? null), {
      tradingResult: 14.4,
      fees: 0.3,
      executionCost: 1.2,
      total: 12.9,
    });
    assert.deepEqual([c1()?.unrealized.stale, c1()?.unrealized.markAt], [false, END - HOUR]);
  });
  void it("a stale mark gives a stale figure from the last good value and its time; no value gives no figure", () => {
    const stale = c1({
      marks: new Map([[markKey(PAPER.id, "c1"), mark("c1", 60, 43.2, 41.4, 0.6, true)]]),
    });
    assert.deepEqual(
      [
        stale?.unrealized.stale,
        stale?.unrealized.staleReasons,
        stale?.unrealized.markAt,
        view(stale?.unrealized.exit ?? null)?.total,
      ],
      [true, ["feed_not_confirmed"], END - HOUR, 11.1],
    );
    const none = c1({ marks: new Map() });
    assert.deepEqual(
      [none?.unrealized.exit, none?.unrealized.stale, num(none?.equityValue ?? 0n)],
      [null, true, 30.3],
    );
  });
  void it("pending settlement: the expected payout, labeled pending, in neither realized nor unrealized", () => {
    const p = c1({ pending: new Set(["c1"]), expectedPayout: new Map([["c1", 1]]) });
    // 60 expected at 1 = 60, against cost 30 and fee 0.30
    assert.deepEqual(
      [p?.pending.is, view(p?.pending.parts ?? null), p?.unrealized.exit, p?.unrealized.mid],
      [true, { tradingResult: 31.2, fees: 0.3, executionCost: 1.2, total: 29.7 }, null, null],
    );
    const a = accountPnl(input({ pending: new Set(["c1"]), expectedPayout: new Map([["c1", 1]]) }));
    assert.deepEqual(
      [
        shown(a.pending.parts).total,
        a.pending.contracts,
        shown(a.unrealized.exit).total,
        shown(a.realized.all).total,
      ],
      [29.7, ["c1"], 1.5, 7.6],
    );
    // with no official result the pending figure is unknown, not zero
    assert.deepEqual(accountPnl(input({ pending: new Set(["c1"]) })).pending.unknown, ["c1"]);
  });
  void it("settlements and voids, with a fee refund, reported apart", () => {
    const paid = ev({
      type: "settlement",
      contractId: "c1",
      quantity: 60,
      amount: 60,
      venueTime: END - 2 * HOUR,
    });
    const voided = ev({
      type: "refund",
      contractId: "c2",
      quantity: 50,
      amount: 20,
      venueTime: END - 2 * HOUR,
    });
    const a = accountPnl(input({ events: [...EVENTS, paid, voided], marks: new Map() }));
    // settlement: 60 − 30 − 0.30 = 29.7; void: 20 − 20 = 0
    assert.deepEqual(
      [
        shown(a.realized.settlements).total,
        shown(a.realized.voids).total,
        shown(a.realized.closes).total,
        shown(a.realized.all).total,
      ],
      [29.7, 0, 7.6, 37.3],
    );
    assert.deepEqual(
      [shown(a.unrealized.exit).total, a.positions.every((p) => p.pnl.open.quantity === 0n)],
      [0, true],
    );
  });
  void it("every figure's parts add up to its total exactly, under both lot methods, at 1¢ and 99¢", () => {
    const extremes = [
      buy("c7", 1000, 0.01, { links: { callId: 7 } }),
      fee("c7", "buy", -0.005),
      sell("c7", 333, 0.99),
      fee("c7", "sell", -0.0033),
    ];
    for (const method of ["fifo", "average"] as const) {
      const a = accountPnl(
        input({
          method,
          events: [...EVENTS, ...extremes],
          marks: new Map([
            ...MARKS,
            [markKey(PAPER.id, "c7"), mark("c7", 667, 6.67, 6.003, 0.000667)],
          ]),
        }),
      );
      const all = [
        a.realized.closes,
        a.realized.settlements,
        a.realized.voids,
        a.realized.account,
        a.realized.all,
        a.unrealized.exit,
        a.unrealized.mid,
        a.pending.parts,
        ...a.positions.flatMap((p) => [
          p.pnl.unrealized.exit,
          p.pnl.unrealized.mid,
          ...p.pnl.realizedEvents.map((e) => e.parts),
        ]),
      ];
      for (const p of all) assert.ok(p === null || adds(p));
      assert.equal(a.method, method);
    }
  });
});

void describe("the tie-out to balances (Task 023)", () => {
  void it("from nothing to the end: equity = flows + realized + unrealized, to the millionth", () => {
    const a = accountPnl(input());
    // cash 1000 − 50 − 0.5 + 28 − 0.2 − 20 = 957.3; equity 957.3 + 41.4 + 21.5 = 1020.2
    assert.deepEqual([num(a.cash), num(a.equity), num(a.flows.net)], [957.3, 1020.2, 1000]);
    const p = periodPnl(null, a);
    assert.deepEqual(
      [
        shown(p.realized.all).total,
        shown(p.unrealizedChange).total,
        num(p.total),
        num(p.endEquity),
        p.tieOut.ok,
        num(p.tieOut.difference),
        p.final,
      ],
      [7.6, 12.6, 20.2, 1020.2, true, 0, true],
    );
  });
  void it("for a period inside the history, under both methods, and for a period with no activity", () => {
    for (const method of ["fifo", "average"] as const) {
      const start = accountPnl(
        input({
          method,
          asOf: f1.venueTime,
          marks: new Map([[markKey(PAPER.id, "c1"), mark("c1", 100, 51, 49, 1)]]),
        }),
      );
      const p = periodPnl(start, accountPnl(input({ method })));
      // start equity 949.5 + 49 = 998.5; the period earned 1020.2 − 998.5 = 21.7 with no flow
      assert.deepEqual(
        [num(p.startEquity), num(p.flows.net), num(p.total), p.tieOut.ok, p.method],
        [998.5, 0, 21.7, true, method],
      );
    }
    const idle = periodPnl(accountPnl(input()), accountPnl(input({ asOf: END })));
    assert.deepEqual([num(idle.total), num(idle.flows.net), idle.tieOut.ok], [0, 0, true]);
  });
  void it("with transfers, adjustments, account fees, a settlement correction and stale marks, it still ties", () => {
    const wrong = ev({
      type: "settlement",
      contractId: "c2",
      quantity: 50,
      amount: 0,
      venueTime: END - 5 * HOUR,
    });
    const extra = [
      ev({ type: "transfer", amount: -200, note: "to another venue", venueTime: T0 + 40 * HOUR }),
      ev({
        type: "adjustment",
        amount: 3.21,
        source: "manual",
        note: "venue credit",
        venueTime: T0 + 41 * HOUR,
      }),
      ev({ type: "fee", amount: -1.5, venueTime: T0 + 42 * HOUR }),
      wrong,
      {
        ...ev({ type: "settlement", amount: 0 }),
        ...reversal(wrong, "the venue corrected the result"),
      },
      ev({
        type: "settlement",
        contractId: "c2",
        quantity: 50,
        amount: 50,
        venueTime: END - 4 * HOUR,
      }),
    ];
    const a = accountPnl(
      input({
        events: [...EVENTS, ...extra],
        marks: new Map([[markKey(PAPER.id, "c1"), mark("c1", 60, 43.2, 41.4, 0.6, true)]]),
      }),
    );
    const p = periodPnl(null, a);
    assert.deepEqual(
      [
        num(p.flows.transfers),
        num(p.flows.adjustments),
        shown(p.realized.account).total,
        shown(p.realized.settlements).total,
      ],
      [-200, 3.21, -1.5, 30],
    );
    // the stale mark is flagged and the period is not final, though it ties
    assert.deepEqual([p.tieOut.ok, p.final, p.stale], [true, false, ["c1"]]);
  });
  void it("a case that must fail: a fee the P&L cannot place leaves a difference, the events are shown, and nothing is final", () => {
    const orphan = fee("c9", "buy", -0.75, { venueTime: T0 + 50 * HOUR });
    const p = periodPnl(null, accountPnl(input({ events: [...EVENTS, orphan] })));
    assert.deepEqual(
      [p.tieOut.ok, num(p.tieOut.difference), p.tieOut.events, p.final],
      [false, -0.75, [orphan.id], false],
    );
  });
  void it("as of a past time, P&L and equity are those of that time", () => {
    const early = accountPnl(input({ asOf: f1.venueTime, marks: new Map() }));
    // only the deposit, the first buy and its fee: nothing realized, the position carried at cost
    assert.deepEqual(
      [num(early.cash), num(early.equity), shown(early.realized.all).total, early.positions.length],
      [949.5, 1000, 0, 1],
    );
    assert.equal(accountPnl(input({ asOf: T0 })).positions.length, 0);
    assert.ok(b2.venueTime > f1.venueTime);
  });
});

void describe("the dollar view and the currency effect (Task 023)", () => {
  const usdc = { accountId: LIVE.id, currency: "USDC" };
  const events = [
    ev({ type: "deposit", amount: 500, venueTime: T0 + HOUR, ...usdc }),
    ev({ type: "deposit", amount: 100, venueTime: T0 + 20 * HOUR, ...usdc }),
    buy("c1", 100, 0.5, { venueTime: T0 + 21 * HOUR, ...usdc }),
    sell("c1", 100, 0.7, { venueTime: T0 + 22 * HOUR, ...usdc }),
  ];
  const at = (t: number) =>
    accountPnl(input({ account: LIVE, events, asOf: t, marks: new Map(), decisionMid: new Map() }));
  const p = periodPnl(at(T0 + 2 * HOUR), at(END));
  const rate = (usd: number, t: number) => ({ currency: "USDC", usd, source: "recorded", at: t });
  void it("the currency effect is the starting equity revalued, kept apart from trading P&L, and the dollar figures add exactly", () => {
    // in USDC: 500 → 620 with a 100 deposit and 20 earned. Rates 0.999 → 1.001
    assert.deepEqual(
      [num(p.startEquity), num(p.flows.net), num(p.total), num(p.endEquity), p.tieOut.ok],
      [500, 100, 20, 620, true],
    );
    const d = dollarView(p, rate(0.999, T0), rate(1.001, END));
    assert.ok(d.available);
    // 499.5 + 100.1 + 20.02 + 1.00 = 620.62
    assert.deepEqual(
      [
        num(d.startEquity),
        num(d.flows),
        num(d.total),
        num(d.currencyEffect),
        num(d.endEquity),
        num(d.revaluation),
      ],
      [499.5, 100.1, 20.02, 1, 620.62, 1],
    );
    assert.equal(
      d.startEquity + d.flows + d.realized + d.unrealizedChange + d.currencyEffect,
      d.endEquity,
    );
    assert.equal(d.total, micro(20.02));
  });
  void it("with no change in the rate there is no currency effect; with no rate there is no dollar view", () => {
    const same = dollarView(p, rate(1, T0), rate(1, END));
    assert.ok(same.available);
    assert.equal(num(same.currencyEffect), 0);
    const none = dollarView(p, null, rate(1, END));
    assert.deepEqual(
      [none.available, none.available ? "" : none.reason],
      [false, "no dollar rate for USDC at the period's start"],
    );
  });
});
