import assert from "node:assert/strict";
import test from "node:test";

import { awayBps, parseScheduleLine } from "./line.ts";

const ml = (home: string | null, away: string | null, draw?: string | null) => ({
  odds: [
    {
      provider: { name: "DraftKings" },
      spread: -6.5,
      moneyline: {
        ...(home ? { home: { open: { odds: "-200" }, close: { odds: home } } } : {}),
        ...(away ? { away: { close: { odds: away } } } : {}),
        ...(draw ? { draw: { close: { odds: draw } } } : {}),
      },
    },
  ],
});

void test("a two-way line is the moneyline with the vig removed", () => {
  const line = parseScheduleLine(ml("-288", "+235"), false);
  assert.ok(line);
  // -288 is 74.2%, +235 is 29.9%: 71.3% once they sum to one.
  assert.equal(line.homeBps, 7132);
  assert.equal(line.drawBps, undefined);
  assert.equal(awayBps(line), 2868);
  assert.equal(line.book, "DraftKings");
});

void test("a soccer line carries the draw and the three sum to one", () => {
  const line = parseScheduleLine(ml("-105", "+260", "+280"), true);
  assert.ok(line);
  assert.ok(line.drawBps !== undefined);
  assert.equal(line.homeBps + line.drawBps + awayBps(line), 10_000);
  assert.ok(line.homeBps > awayBps(line));
});

void test("a soccer game without a draw price has no line", () => {
  assert.equal(parseScheduleLine(ml("-105", "+260"), true), undefined);
});

void test("no moneyline means no line, even when a spread is posted", () => {
  assert.equal(parseScheduleLine(ml(null, null), false), undefined);
  assert.equal(parseScheduleLine(ml("-288", null), false), undefined);
});

void test("no odds block, or an empty one, is no line", () => {
  assert.equal(parseScheduleLine({}, false), undefined);
  assert.equal(parseScheduleLine({ odds: [null] }, false), undefined);
  assert.equal(parseScheduleLine(null, false), undefined);
});

void test("prices that are not a posted market are refused", () => {
  // Both sides underdogs: the pair sums to under one.
  assert.equal(parseScheduleLine(ml("+150", "+150"), false), undefined);
  // A side past 99% after the vig is removed.
  assert.equal(parseScheduleLine(ml("-100000", "+10000"), false), undefined);
  assert.equal(parseScheduleLine(ml("EVEN", "-120"), false), undefined);
});

void test("the latest price is used, and the first one when there is no latest", () => {
  const open = parseScheduleLine(
    {
      odds: [{ moneyline: { home: { open: { odds: "-150" } }, away: { open: { odds: "+130" } } } }],
    },
    false,
  );
  assert.ok(open);
  assert.equal(open.book, null);
  assert.equal(open.homeBps, 5798);
});
