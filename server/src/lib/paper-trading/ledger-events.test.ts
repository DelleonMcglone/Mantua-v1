import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { balancesAt } from "../ledger/balances.ts";
import { invalid } from "../ledger/events.ts";
import { positionsAt } from "../ledger/positions.ts";
import type { Account, LedgerEvent, NewEvent } from "../ledger/types.ts";
import { micro } from "../pnl/dec.ts";
import { runEngine } from "./engine.ts";
import { bookAt, C, engine, order, T0 } from "./engine-fake.ts";
import { depositEvent, fillEvents, settlementEvent } from "./ledger-events.ts";

const A: Account = {
  id: "paper-1",
  type: "paper",
  venue: "polymarket",
  currency: "USD",
  label: "strategy A",
};
const stored = (es: NewEvent[]): LedgerEvent[] =>
  es.map((e, k) => ({ ...e, id: k + 1, recordedAt: e.venueTime }));

describe("paper events in the Task 022 ledger", () => {
  it("every event is a valid ledger event; balances and positions follow from them", () => {
    const s = engine({ [A.id]: "1000" });
    const o = order({ accountId: A.id, quantity: micro("150") });
    runEngine(s, {
      orders: [o],
      events: [
        bookAt(
          T0,
          [],
          [
            ["0.50", "100"],
            ["0.52", "100"],
          ],
        ),
      ],
      cancels: [],
      from: T0,
      to: T0 + 10_000,
    });
    const es = [
      depositEvent(A, micro("1000"), T0 - 1),
      ...s.fills.flatMap((f, k) => fillEvents(A, o, f, k + 1)),
    ];
    for (const e of es) assert.deepEqual(invalid(e), []);
    assert.deepEqual(
      es.map((e) => `${e.type} ${String(e.amount)}`),
      ["deposit 1000", "fill -50", "fee -1.25", "fill -26", "fee -0.624"],
    );
    assert.ok(es.every((e) => e.source === "paper" && e.note?.includes("simulated") === true));
    assert.equal(es[1].links?.paper?.settingsVersion, 1);
    const ledger = stored(es);
    const b = balancesAt(A, ledger, T0 + 10_000);
    assert.equal(b.cash, 922.126);
    const p = positionsAt(ledger, T0 + 10_000)[0];
    assert.equal(p.quantity, 150);
    assert.equal(p.costBasis, 77.874);
  });
  it("settlement pays what the venue paid; a void refunds the fill cost or the mid", () => {
    const paid = settlementEvent(
      A,
      C,
      micro("150"),
      micro("76"),
      { kind: "paid", payout: micro("1") },
      T0,
    );
    assert.ok(paid);
    assert.equal(paid.type, "settlement");
    assert.equal(paid.amount, 150);
    const half = settlementEvent(
      A,
      C,
      micro("150"),
      micro("76"),
      { kind: "paid", payout: micro("0.5") },
      T0,
    );
    assert.equal(half?.amount, 75);
    const voided = settlementEvent(
      A,
      C,
      micro("150"),
      micro("76"),
      { kind: "void", refund: "cost", mid: null },
      T0,
    );
    assert.deepEqual([voided?.type, voided?.amount, voided?.quantity], ["refund", 76, 150]);
    const mid = settlementEvent(
      A,
      C,
      micro("150"),
      micro("76"),
      { kind: "void", refund: "mid", mid: micro("0.41") },
      T0,
    );
    assert.equal(mid?.amount, 61.5);
    for (const e of [paid, half, voided, mid]) assert.deepEqual(invalid(e as NewEvent), []);
    const ledger = stored([
      depositEvent(A, micro("100"), T0 - 2),
      { ...(voided as NewEvent), venueTime: T0 },
    ]);
    assert.equal(settlementEvent(A, C, 0n, 0n, { kind: "paid", payout: micro("1") }, T0), null);
    assert.equal(ledger.length, 2);
  });
});
