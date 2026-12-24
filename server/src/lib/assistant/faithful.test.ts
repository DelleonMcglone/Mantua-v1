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

// ── F-3 (2026-12-23): signs, whole numbers, formats and bounded work ─────────

const fails = (answer: string, results: readonly unknown[]) =>
  checkFaithfulness(answer, results).unsupported.map((u) => u.text);
const passes = (answer: string, results: readonly unknown[]) => {
  assert.deepEqual(fails(answer, results), [], answer);
};

test("F-3 sign: a loss is never shown as a gain, nor a gain as a loss", () => {
  const down = [{ pnlUsd: -42.5, change: -0.031 }];
  const up = [{ pnlUsd: 42.5, change: 0.031 }];
  for (const t of [
    "P&L is $42.50.",
    "P&L is +$42.50.",
    "A gain of $42.50.",
    "Up 3.1%.",
    "| P&L | $42.50 |",
  ])
    assert.equal(fails(t, down).length, 1, `${t} against a loss`);
  for (const t of [
    "P&L is -$42.50.",
    "P&L is −$42.50.",
    "P&L is $-42.50.",
    "P&L is **−$42.50**.",
    "P&L is minus $42.50.",
    "P&L is negative $42.50.",
    "A loss of $42.50.",
    "A $42.50 loss.",
    "Down 3.1%.",
    "| P&L | -$42.50 |",
  ]) {
    assert.equal(fails(t, up).length, 1, `${t} against a gain`);
    passes(t, down);
  }
  passes("P&L is $42.50, or +$42.50, up 3.1%.", up);
});

test("F-3 sign: a value labelled as the size of a loss may be called one", () => {
  passes("The maximum loss is $4.27.", [{ maxLossUsd: 4.27 }]);
  passes("A loss of $4.27 at most.", [{ worst: { lossUsd: 4.27 } }]);
  passes("| Daily loss limit | $600 |\nThe daily loss limit is $600.", [
    { limit: "daily loss limit", limitUsd: 600, usedUsd: 0 },
  ]);
  assert.deepEqual(fails("A loss of $4.27.", [{ gainUsd: 4.27 }]), ["$4.27"]);
});

test("F-3 sign: a hyphen that joins or lists is not a minus", () => {
  const r = [{ low: 58, high: 62, count: 49, minutes: 90, title: "margin 3 to 7" }];
  passes("- 49 contracts\n- 58-62¢, 58–62¢\n- kickoff − 90 minutes, a margin of 3-7", [
    ...r,
    { bid: 0.58, ask: 0.62 },
  ]);
  assert.deepEqual(fails("A margin of 3-8.", r), ["8"], "both ends of a range are claims");
  passes("Off by ±1.2%.", [{ error: -0.012 }]);
});

test("F-3 whole numbers match exactly, not a decimal that rounds to them", () => {
  const r = [{ x: 4.6, y: 0.42, contracts: 10 }];
  for (const t of [
    "5 games",
    "0 games",
    "$5",
    "$0",
    "9 contracts",
    "11 contracts",
    "100 contracts",
    "1 contract",
  ])
    assert.equal(fails(t, r).length, 1, t);
  passes("10 contracts, $10, 4.6 and 0.4", r);
  passes("$0 used, 0 trades, 0%, 0¢ and 0.0%", [{ used: 0 }]);
});

test("F-3 whole numbers: digits of a date, time, id or hash support no count", () => {
  const r = [
    {
      asOf: "2026-11-24T14:23:08.361Z",
      gameId: "2026_12_GB_LA",
      contractId: "72503454614641817868294826953767154622",
      model: "v_fix+82bd451eb7f9",
      id: "0b7714aa-1111-4222-8333-944455566677",
    },
  ];
  for (const n of [8, 11, 12, 14, 23, 24, 82, 361, 451, 4222, 7250, 2026_1])
    assert.equal(fails(`There are ${String(n)} games.`, r).length, 1, String(n));
  passes("Week 12 of the 2026 season, as of Nov 24, November 24, 2026 and 2026-11-24.", r);
  passes("Contract 72503454614641817868294826953767154622 on 2026_12_GB_LA.", r);
  assert.equal(fails("Week 13.", r).length, 1);
  assert.equal(fails("On Nov 25.", r).length, 1);
  assert.equal(fails("Contract 72503454614641817868294826953767154623.", r).length, 1);
});

test("F-3 a count does not support a percentage or cents of the same digits", () => {
  assert.deepEqual(fails("7% and 7¢", [{ games: 7 }]), ["7%", "7¢"]);
  passes("7% and 7¢", [{ a: 0.07 }]);
  passes("7% and 7¢", [{ note: "it is 7%, or 7¢" }]);
  passes("7%", [{ feePct: 7 }]);
});

test("F-3 decimals and usual formats still match within the precision written", () => {
  const r = [{ p: 0.6231, ask: 0.42, usd: 10_000, small: -0.005, bps: 0.015, big: 1234.5 }];
  passes(
    "62.31%, 62.3%, 62%, 0.6231, 0.62, 62 percent; 42¢, 42 cents, $0.42, $.42; $10,000, 10000, $10k; (-0.005), −0.5%; 150 bps, 1.5 points; $1,234.50 and 1,234.5",
    r,
  );
  for (const t of [
    "62.4%",
    "0.63",
    "63%",
    "43¢",
    "$0.43",
    "$10,001",
    "$11k",
    "−0.6%",
    "151 bps",
    "$1,234.60",
  ])
    assert.equal(fails(t, r).length, 1, t);
});

test("F-3 adversarial text: hidden, split or foreign digits are read, not skipped", () => {
  const r = [{ p: 0.62 }];
  for (const t of [
    "7\u200B0%",
    "７０％",
    "**70**%",
    "$250k",
    "$3 million",
    "1e6",
    "70.1.1",
    "70%-ish",
    "edge-70%",
    "60-70%",
    "70_%",
    "$.70",
  ])
    assert.ok(fails(t, r).length >= 1, t);
});

test("F-3 bounded: long and adversarial inputs finish quickly, and an oversized answer fails", () => {
  const n = 100_000;
  const big = Array.from({ length: 50_000 }, (_, i) => ({
    v: i + 0.5,
    t: `row ${String(i)} is ${String(i)}`,
  }));
  const units = [
    "a",
    "A-",
    "a-",
    "a.",
    "\n",
    " ",
    "1",
    "1,",
    "1,111,",
    "9 ",
    "$",
    "-",
    "−$",
    "Aa ",
    "Aa  ",
    "A'",
    "loss ",
    "down ",
    "loss of 9 ",
    "Jan ",
    "week ",
    "1.",
    "_",
    "0-",
    "e1",
    "*",
    "(",
    ". ",
    "Aa Ab 7.3% ",
  ];
  const t0 = performance.now();
  for (const u of units) {
    const at = performance.now();
    checkFaithfulness(u.repeat(Math.floor(n / u.length)), RESULTS);
    checkFaithfulness("9%", [{ note: u.repeat(Math.floor(n / u.length)) }]);
    const ms = performance.now() - at;
    assert.ok(ms < 3_000, `${JSON.stringify(u)} took ${ms.toFixed(0)} ms`);
  }
  checkFaithfulness("123456.7 ".repeat(11_000), big);
  assert.ok(performance.now() - t0 < 20_000);
  assert.deepEqual(checkFaithfulness("a".repeat(100_001), RESULTS).ok, false);
});

test("F-3 names: a bold name is not joined to the heading after it", () => {
  passes("**Miami Dolphins**\n\n**Limits** none", RESULTS);
  assert.deepEqual(fails("**Harbor Hawks** win", RESULTS), ["Harbor Hawks"]);
});
