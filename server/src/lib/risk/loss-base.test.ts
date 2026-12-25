import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { EventType, LedgerEvent } from "../ledger/types.ts";
import { openingMoney } from "./loss-base.ts";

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
/** The base of a period (100, 1000] from each account's events. */
const base = (accounts: Record<string, LedgerEvent[]>, replaced: [string, string][] = []) =>
  openingMoney(
    Object.entries(accounts).flatMap(([accountId, xs]) => xs.map((e) => ({ ...e, accountId }))),
    100,
    1000,
    new Map(replaced),
  );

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
  void it("one account's first trade ends it for all; at one moment, the order recorded decides", () => {
    const [before, first] = [ev("deposit", 700, 300), ev("fee", -5, 300)];
    const [tie, later] = [ev("deposit", 9000, 300), ev("deposit", 9000, 301)];
    assert.equal(
      base({ a: [ev("deposit", 500, 200), first], b: [before], c: [tie], d: [later] }),
      1200,
    );
  });
  void it("a reset before the first P&L counts once, at its new size; one after it does not count", () => {
    const chain: [string, string][] = [
      ["a2", "a"],
      ["a3", "a2"],
    ];
    const a = [ev("deposit", 500, 200)];
    const a2 = [ev("deposit", 50, 210)];
    assert.equal(base({ a, a2, a3: [ev("deposit", 70, 220)] }, chain), 70);
    const lost = ev("fee", -5, 215);
    assert.equal(base({ a, a2: [...a2, lost], a3: [ev("deposit", 9000, 215)] }, chain), 50);
  });
  void it("P&L before there is any money does not end it", () => {
    assert.equal(base({ z: [ev("fee", -1, 150)], a: [ev("deposit", 500, 200)] }), 500);
  });
  void it("leaves out what happened outside the period, and reversed events", () => {
    const wrong = ev("deposit", 800, 210);
    assert.equal(
      base({
        b: [ev("fee", -1, 100), ev("deposit", 300, 220), ev("deposit", 9, 1001)],
        c: [wrong, ev("deposit", -800, 230, wrong.id)],
      }),
      300,
    );
  });
  void it("is never below zero, and zero with no events", () => {
    assert.equal(base({ a: [ev("withdrawal", -50, 200)] }), 0);
    assert.equal(base({}), 0);
  });
});
