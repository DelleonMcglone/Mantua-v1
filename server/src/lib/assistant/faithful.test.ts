/**
 * Task 032 — the faithfulness checker, including numbers and names that
 * must fail.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFaithfulness } from "./faithful.ts";

const RESULTS = [
  {
    contractId: "tok-mia",
    gameId: "2026_12_NYJ_MIA",
    call: "Wait",
    payoutProbability: 0.6231,
    marketMid: 0.585,
    netEvUsd: 0.42,
    interval: [-0.012, 0.081],
    maxLossUsd: 4.27,
    contracts: 10,
    team: "Miami Dolphins",
  },
];

test("numbers in their usual forms match their tool values within written precision", () => {
  const ok = checkFaithfulness(
    "Mantua's call is Wait. Payout probability 62.3% against a market mid of 58.5¢; net EV $0.42 on 10 contracts, maximum loss $4.27, interval −1.2% to 8.1%.",
    RESULTS,
  );
  assert.deepEqual(ok.unsupported, []);
  assert.ok(ok.checked >= 8);
});

test("a number no tool returned fails, even close to one", () => {
  const r = checkFaithfulness("The Dolphins win 70% of the time and the edge is $0.55.", RESULTS);
  assert.deepEqual(
    r.unsupported.map((u) => u.text),
    ["70%", "$0.55"],
  );
  assert.equal(
    checkFaithfulness("Payout probability 62.5%.", RESULTS).ok,
    false,
    "62.5 is not 62.31 at one decimal",
  );
  assert.deepEqual(
    checkFaithfulness("A gap of 3.8 points.", RESULTS).unsupported.map((u) => u.text),
    ["3.8 points"],
    "a difference the model worked out itself is not a tool value",
  );
});

test("a call or a name no tool returned fails", () => {
  assert.deepEqual(checkFaithfulness("Mantua's call is Actionable.", RESULTS).unsupported, [
    { text: "Actionable", kind: "call" },
  ]);
  assert.deepEqual(checkFaithfulness("Miami Dolphins at Wait.", RESULTS).unsupported, []);
  assert.deepEqual(checkFaithfulness("Tua Tagovailoa is out.", RESULTS).unsupported, [
    { text: "Tua Tagovailoa", kind: "name" },
  ]);
});

test("identifiers, dates, times and list numbering are not claims", () => {
  const r = checkFaithfulness(
    "1. Game 2026_12_NYJ_MIA (tok-mia) on 2026-11-29 at 18:00 — call Wait.\n2. Nothing else.",
    RESULTS,
  );
  assert.deepEqual(r.unsupported, []);
});

test("a number a tool wrote in its own text is supported", () => {
  const r = checkFaithfulness("Task 009 has no stored explanation for week 11.", [
    { note: "Task 009 has no stored explanation (stored: week 11)" },
  ]);
  assert.deepEqual(r.unsupported, []);
  assert.equal(checkFaithfulness("Week 12 is next.", [{ note: "week 11" }]).ok, false);
});
