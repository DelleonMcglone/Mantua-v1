import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { EventType, LedgerEvent } from "../ledger/types.ts";
import { firstPnlAt, openingMoney } from "./loss-base.ts";

let id = 0;
const ev = (type: EventType, amount: number, venueTime: number, reverses: number | null = null) =>
  ({
    id: ++id,
    accountId: "a",
    venue: "polymarket",
    type,
    contractId: null,
    side: null,
    quantity: null,
    price: null,
    amount,
    currency: "USD",
    venueTime,
    recordedAt: venueTime,
    source: "paper",
    venueRecordId: null,
    reverses,
    estimated: false,
    note: "test",
    links: null,
  }) satisfies LedgerEvent;
/** The base of a period (100, 1000] from its events. */
const base = (accounts: Record<string, LedgerEvent[]>, archived: string[] = []) => {
  const m = new Map(Object.entries(accounts));
  return openingMoney(m, 100, 1000, firstPnlAt(m, 100, 1000), new Set(archived));
};

void describe("the money loss limits are measured on when a period starts with none", () => {
  void it("counts what was put in, less what was taken out, up to the first P&L", () => {
    assert.equal(base({ a: [ev("deposit", 500, 200)] }), 500);
    assert.equal(
      base({
        a: [
          ev("deposit", 500, 200),
          ev("withdrawal", -100, 250),
          ev("fee", -5, 300),
          ev("deposit", 9000, 400),
        ],
      }),
      400,
    );
  });
  void it("one account's first trade ends it for all: accounts opened later do not count", () => {
    const a = [ev("deposit", 500, 200), ev("fee", -5, 300)];
    assert.equal(base({ a, b: [ev("deposit", 700, 300)], c: [ev("deposit", 9000, 301)] }), 1200);
  });
  void it("leaves out archived accounts, what happened outside the period, and reversed events", () => {
    const wrong = ev("deposit", 800, 210);
    assert.equal(
      base(
        {
          a: [ev("deposit", 500, 200)],
          b: [ev("fee", -1, 100), ev("deposit", 300, 220), ev("deposit", 9, 1001)],
          c: [wrong, ev("deposit", -800, 230, wrong.id)],
        },
        ["a"],
      ),
      300,
    );
  });
  void it("is never below zero, and zero with no events", () => {
    assert.equal(base({ a: [ev("withdrawal", -50, 200)] }), 0);
    assert.equal(base({}), 0);
  });
});
