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

// ── Review round 1: every reported case, in both directions ─────────────────

const LOST = [{ pnlUsd: -42.5 }];
const MADE = [{ pnlUsd: 42.5 }];

test("F-3 sign notation: every way of writing a negative needs a negative value", () => {
  for (const t of [
    "P&L is −\\$42.50.",
    "P&L is \u2011$42.50.",
    "P&L is \u2010$42.50.",
    "P&L is \u2012$42.50.",
    "P&L is –$42.50.",
    "P&L is —$42.50.",
    "P&L is ($42.50).",
    "| P&L | ($42.50) |",
    "P&L is - $42.50.",
    "P&L is − 42.50.",
    "P&L is -US$42.50.",
    "P&L is -USD 42.50.",
    "P&L is −\u200E$42.50.",
    "P&L is &minus;$42.50.",
    "P&L is -<b>$42.50</b>.",
    "P&L is -~$42.50.",
  ]) {
    assert.equal(fails(t, MADE).length, 1, `${t} against a gain`);
    passes(t, LOST);
  }
});

test("F-3 sign wording: a stated loss needs a loss", () => {
  for (const t of [
    "Loss: $42.50",
    "**Loss:** $42.50",
    "| Loss | $42.50 |",
    "| Paper loss | $42.50 |",
    "Negative P&L of $42.50.",
    "You are $42.50 down.",
    "You are $42.50 in the red.",
    "A deficit of $42.50.",
    "The paper account's loss on the Dolphins position is $42.50.",
  ]) {
    assert.equal(fails(t, MADE).length, 1, `${t} against a gain`);
    passes(t, LOST);
  }
});

test("F-3 sign wording: a loss word about something else does not excuse a missing minus", () => {
  for (const t of [
    "The spread is lower, and P&L is $42.50.",
    "Not a loss: P&L is $42.50.",
    "The Dolphins fell but you made $42.50.",
    "| Daily loss limit | none | P&L | $42.50 |",
    "The loss limit is not reached; P&L is $42.50.",
    "P&L after fees is $42.50.",
    "You lost earlier and gained $42.50.",
  ]) {
    assert.equal(fails(t, LOST).length, 1, `${t} against a loss`);
    passes(t, MADE);
  }
  assert.equal(
    fails("The EV is lower than the market implies: 4.2¢ per contract.", [{ ev: -0.042 }]).length,
    1,
  );
});

test("F-3 loss labels are whole words, on the row's own amounts only", () => {
  for (const r of [
    { status: "closed", pnl: 42.5 },
    { closePnl: 42.5 },
    { breakdown: 42.5 },
    { note: "touchdown", pnl: 42.5 },
    { note: "Position closed at a profit of $42.50" },
    { limit: "daily loss limit", equity: 42.5 },
  ])
    assert.equal(fails("A loss of $42.50.", [r]).length, 1, JSON.stringify(r));
  passes("A loss of $42.50.", [{ limit: "daily loss", usedUsd: 42.5 }]);
  passes("A loss of $42.50.", [{ note: "It closed at a loss of $42.50." }]);
});

test("F-3 signs written in a result's own text are kept", () => {
  const r = [{ note: "interval -1.2 points to 9.4 points, fee 150 bps, now −$42.50" }];
  passes("The interval is −1.2¢ to 9.4¢, the fee 1.5%, and P&L −$42.50.", r);
  assert.equal(fails("P&L is $42.50.", r).length, 1);
  assert.equal(fails("The low end is 1.2%.", r).length, 1);
  assert.equal(fails("At 14:23.", [{ x: 1 }]).length, 0);
  assert.equal(fails("There are 23 games.", [{ note: "as of 14:23" }]).length, 1);
});

test("F-3 a loss word beside a count or another idea leaves the number alone", () => {
  const r = [
    { contracts: 10, maxLossUsd: 4.27, games: 3, p: 0.38, stop: 0.4, pays: 5.8, costUsd: 5.9 },
  ];
  for (const t of [
    "Mantua can't break down the costs for 10 contracts.",
    "The maximum loss on 10 contracts is $4.27.",
    "The Dolphins lost 3 games.",
    "The chance of a loss is 38%.",
    "The stop loss is 40¢.",
    "If Miami loses you make $5.80.",
    "If the Jets lose it returns $5.80 on paper.",
    "The most you can lose is $5.90, the cost.",
    "Your maximum loss is $5.90, what you paid.",
  ])
    passes(t, r);
});

test("F-3 a size with no direction may come from a negative value", () => {
  passes("Fees of $1.25 were paid.\n| Fees | $1.25 |\nLuck cost $8.40.", [
    { fees: -1.25, luck: -8.4 },
  ]);
  passes("The market is 3.5 points higher than Mantua. Overpriced by 3.5 points.", [
    { gap: -0.035 },
  ]);
  passes("Miami is favored by 3.5.", [{ spread: -3.5 }]);
  passes("Miami is favored by 3.5 points.", [{ spread: -3.5 }]);
});

test("F-3 scaled, foreign and oddly joined amounts are all read", () => {
  const r = [{ x: 5, games: 70, seven: 7, usd: 600_000 }];
  for (const t of [
    "$1 million",
    "$1M",
    "$250K",
    "$3m",
    "$3MM",
    "$3B",
    "1.5m",
    "$5 trillion",
    "$5 mil",
    "5  million",
    "5-million",
    "70 pct",
    "70 per cent",
    "70 pp",
    "70    %",
    "70-percent",
    "7 bp",
    "3×",
    "3x",
    "edge_70%",
    "٧٠%",
    "$42.50USD",
    "250USDC",
    "70:30",
    "71. ",
  ])
    assert.ok(fails(t, r).length >= 1, t);
  passes("$600k, $0.6 million, $0.6M and 5e0", r);
  // A ratio is stored as a plain number, so a multiple needs that exact number.
  passes("7× and 7x", r);
  passes("$1.2 billion and $12 thousand", [{ a: 1.2e9, b: 12_000 }]);
  assert.equal(fails("2026 contracts", [{ asOf: "2026-11-24" }]).length, 1);
  passes("The 49ers' 1st game, a 24-hour window, Task-9.", [{ x: 1 }]);
});

test("F-3 other date orders are read as dates, and must be in the results", () => {
  const r = [{ asOf: "2026-11-24T14:23:08Z" }];
  passes("24 November 2026, 24 Nov and 11/24/2026.", r);
  for (const t of ["25 November 2026", "25 Nov", "11/25/2026"])
    assert.ok(fails(t, r).length >= 1, t);
});

test("F-3 tolerance is the precision written, no more", () => {
  const r = [{ p: 0.6231, usd: 299.9961 }];
  passes("$300", r);
  for (const t of ["62.4%", "62.2%", "0.627", "0.619", "$299", "$301", "300 games"])
    assert.equal(fails(t, r).length, 1, t);
});

test("F-3 bounded: joined runs, many names, and deep or hostile results", () => {
  const n = 60_000;
  const joined = ["_", "-", ".", "*", " ", "\n", "1", ",", "$", "(", "|", "<", "&", "\\", "a_"];
  const at = performance.now();
  for (const u of joined) {
    const s = `a${u.repeat(Math.floor(n / u.length))}a`;
    checkFaithfulness(s, RESULTS);
    checkFaithfulness("9%", [{ note: s }]);
  }
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const names = Array.from({ length: 4_000 }, (_, i) => {
    const w =
      (letters[i % 26] ?? "a") +
      (letters[Math.floor(i / 26) % 26] ?? "a") +
      (letters[Math.floor(i / 676) % 26] ?? "a");
    return `Qa${w} Zb${w}.`;
  }).join(" ");
  const big = [{ note: "lorem ipsum dolor ".repeat(60_000) }];
  assert.equal(checkFaithfulness(names, big).ok, false);
  let deep: unknown = 5;
  for (let i = 0; i < 20_000; i += 1) deep = { a: deep };
  assert.equal(checkFaithfulness("5 games", [deep]).ok, false);
  const ms = performance.now() - at;
  assert.ok(ms < 10_000, `${ms.toFixed(0)} ms`);
});

// ── Review round 2: only the words that govern an amount decide its sign ─────

test("F-3 a loss word elsewhere in the sentence leaves the other amounts alone", () => {
  const r = [
    { ev: -0.042, p: 0.543, price: 0.585, equity: 9957.5, deposit: 10_000, week: -42.5 },
    { used: 0.45, limitUsd: 600, chance: 0.38, costUsd: 5.9, call: "Pass" },
  ];
  for (const t of [
    "Pass because net EV is negative: the payout probability is 54.3% against a price of 58.5¢.",
    "Net EV is negative with a 54.3% payout probability.",
    "The EV is negative because the 58.5¢ price is above the 54.3% payout probability.",
    "The paper account is down this week with equity of $9,957.50.",
    "After the loss your paper equity is $9,957.50.",
    "You lost $42.50 of your $10,000 paper equity.",
    "Paper equity is $9,957.50 down $42.50 this week.",
    "Daily loss is 45% of the limit.",
    "Today's loss uses 45% of the $600 limit.",
    "A 38% loss probability.",
    "You lose 38% of the time.",
    "If the Dolphins lose, you lose your $5.90.",
    "You'd lose the $5.90 you paid.",
    "The price fell to 58.5¢.",
    "It is down from 58.5¢.",
  ])
    passes(t, r);
});

test("F-3 an amount said twice keeps its sign", () => {
  const r = [{ ev: -0.042, total: -0.42, pct: -0.004, usd: -42.5 }];
  const up = [{ ev: 0.042, total: 0.42, pct: 0.004, usd: 42.5 }];
  for (const t of [
    "Net EV is negative: 4.2¢ per contract, $0.42 in total.",
    "Down 0.4%, or $42.50.",
    "Down 0.4% ($42.50).",
    "You lost 4.2¢ a contract, or $0.42.",
  ]) {
    passes(t, r);
    assert.equal(fails(t, up).length, 2, `${t} against gains`);
  }
  passes("EV is −4.2¢ per contract, or $0.42.", r);
});

test("F-3 falls and drops need a negative value", () => {
  for (const t of [
    "A drop of $42.50.",
    "A decline of $42.50.",
    "A decrease of $42.50.",
    "Equity falls $42.50.",
    "Losses came to $42.50.",
    "You are $42.50 behind.",
    "Equity is $42.50 below its start.",
    "You are $42.50 underwater.",
    "You lost money, about $42.50.",
    "Down this week ($42.50).",
    "Your worst trade is a loss of $42.50.",
    "In May you had a loss of $42.50.",
    "P&L is – $42.50.",
    "P&L is ➖$42.50.",
  ]) {
    passes(t, LOST);
    assert.equal(fails(t, MADE).length, 1, `${t} against a gain`);
  }
});

test("F-3 words that say gain need a positive value", () => {
  for (const t of [
    "You are $42.50 ahead.",
    "You are ahead by $42.50.",
    "Paper equity is $42.50 above its start.",
    "You are up this week ($42.50).",
    "The paper account made money ($42.50).",
    "P&L is $42.50 less fees.",
    "After last week's loss your paper P&L is $42.50.",
    "Despite a losing Sunday your total is $42.50.",
    "No loss of $42.50.",
  ]) {
    passes(t, MADE);
    assert.equal(fails(t, LOST).length, 1, `${t} against a loss`);
  }
});

test("F-3 whole dollars in words have a sign", () => {
  for (const t of [
    "A loss of 42 dollars.",
    "You are down 42 dollars.",
    "You lost 42 USDC.",
    "P&L is - 42.",
    "P&L is (42).",
  ]) {
    passes(t, [{ pnl: -42 }]);
    assert.equal(fails(t, [{ pnl: 42 }]).length, 1, t);
  }
});

test("F-3 comparison signs, dashes, durations and plain brackets are not misread", () => {
  for (const t of ["If bid<ask and 70%>50% then buy", "<about $999>", "Payout is <mid 70% high>"])
    assert.ok(fails(t, [{ x: 1 }]).length >= 1, t);
  passes(
    "Cash - $10,000\n- Price - 58.5¢\nBid - 58¢, ask - 59¢\n10 contracts - $5.90\n58 cents - 59 cents\nPayout probability: (54.3%)\n| Payout | (54.3%) |\n24h volume, 7d window, 60min, 24hr window",
    [{ cash: 10_000, price: 0.585, bid: 0.58, ask: 0.59, contracts: 10, cost: 5.9, p: 0.543 }],
  );
  passes("Miami is a 3-point favorite and a 3.5-point favorite.", [{ a: -3, b: -3.5 }]);
  passes("Luck took away $8.40; it is 3.12% from its peak; a $42.50 hit.", [
    { luck: -8.4, off: -0.0312, pnl: -42.5 },
  ]);
});

test("F-3 a month name is a whole word", () => {
  const r = [{ asOf: "2026-12-11", other: "2026-03-24" }];
  assert.equal(fails("There are 11 decisions.", r).length, 1);
  assert.equal(fails("There are 24 markets.", r).length, 1);
  passes("December 11, Dec 11, March 24 and the 2026 games.", r);
});

// ── Review round 3 ──────────────────────────────────────────────────────────

test("F-3 what is left after costs keeps its sign", () => {
  const minus = [{ ev: -0.042, usd: -0.42, pnl: -42.5 }];
  const plus = [{ ev: 0.042, usd: 0.42, pnl: 42.5 }];
  for (const t of [
    "Net EV after trading costs is 4.2¢ per contract.",
    "Net EV after estimated costs is 4.2¢.",
    "Net EV after fees and costs is $0.42.",
    "P&L after fees and slippage is $42.50.",
    "Net EV at current costs is 4.2¢.",
    "EV net of trading costs is 4.2¢.",
    "What is left after fees and costs is $0.42.",
    "EV exceeds costs by 4.2¢.",
    "The EV is 4.2 points above zero.",
    "Paper equity is $42.50 higher than Monday.",
  ]) {
    passes(t, plus);
    assert.equal(fails(t, minus).length, 1, `${t} against a negative`);
  }
  passes("The cost is 4.2¢. The gap to the market is 4.2¢. Costs exceed the edge by 4.2¢.", minus);
});

test("F-3 'negative' speaks of its own amount, not the next number", () => {
  const r = [{ ev: -0.042, price: 0.585, p: 0.543 }];
  for (const t of [
    "Net EV is negative at 58.5¢.",
    "Net EV is negative at $0.585.",
    "EV is negative: 54.3% payout probability against a 58.5¢ price.",
    "The label is negative: 54.3% vs 58.5¢.",
    "Net EV is negative (4.2¢ per contract).",
    "Net EV is negative: 4.2¢ per contract.",
    "Net EV is negative (−4.2¢).",
  ])
    passes(t, r);
  for (const t of ["Net EV is negative (4.2¢ per contract).", "Net EV is negative: 4.2¢."])
    assert.equal(fails(t, [{ ev: 0.042 }]).length, 1, t);
});

test("F-3 everyday ways to state a loss", () => {
  for (const t of [
    "You lost a total of $42.50.",
    "This week's paper loss stands at $42.50.",
    "The paper loss amounts to $42.50.",
    "The paper account finished down almost $42.50.",
    "You are behind by $42.50.",
    "It may rain. You lost $42.50.",
    "If it settles, fine. You lost $42.50.",
    "You can see it below, you lost $42.50.",
  ]) {
    passes(t, LOST);
    assert.equal(fails(t, MADE).length, 1, `${t} against a gain`);
  }
  passes("The paper drawdown stands at 3.1%, a 3.1% drawdown.", [{ drawdown: -0.031 }]);
});

test("F-3 an amount next to another inherits its sign only when it restates it", () => {
  passes("Paper P&L is −$42.50, 0.4% of equity.", [{ pnl: -42.5, share: 0.004 }]);
  assert.deepEqual(
    fails("Paper P&L is −$42.50, 0.4% of equity.", [{ pnl: -42.5, share: -0.004 }]),
    ["0.4%"],
  );
  assert.deepEqual(fails("P&L is $42.50, or 0.4%.", [{ pnl: 42.5, share: -0.004 }]), ["0.4%"]);
  assert.deepEqual(
    fails("You lost $42.50, and the next trade made $5.80.", [{ a: -42.5, b: -5.8 }]),
    ["$5.80"],
  );
  passes("Miami is 3.5 points behind.", [{ a: 3.5 }]);
  passes("Miami is 3.5 points behind.", [{ a: -3.5 }]);
});

test("F-3 a formatting mark between a word and a number does not hide the number", () => {
  for (const t of [
    "is**73%**",
    "is*73%*",
    "is`73%`",
    "is<b>73%</b>",
    "is\u200B73%",
    "is**<b>$73</b>**",
    "7,345h",
  ])
    assert.equal(fails(`The payout probability ${t}.`, [{ x: 1 }]).length, 1, t);
  passes("The payout probability is**73%**.", [{ p: 0.73 }]);
});

test("F-3 labels and table rows for what is left after costs keep their sign", () => {
  const minus = [{ ev: -0.042, usd: -0.42, pnl: -42.5 }];
  const plus = [{ ev: 0.042, usd: 0.42, pnl: 42.5 }];
  for (const t of [
    "Net EV after costs: 4.2¢ per contract",
    "**Net EV after costs:** 4.2¢ per contract",
    "- Net EV after costs: 4.2¢",
    "| Net EV after costs | 4.2¢ |",
    "Net EV per contract after costs: 4.2¢",
    "Your edge after costs: 4.2%",
    "P&L after fees: $42.50",
    "Net of fees: $42.50",
    "EV net of costs: 4.2¢",
    "Net EV including costs: 4.2¢",
    "EV minus costs: 4.2¢",
    "Net EV after trading costs: $0.42",
    "Net EV after fees, spread and slippage is 4.2¢",
    "Total after costs: $0.42",
  ]) {
    passes(t, plus);
    assert.equal(fails(t, minus).length, 1, `${t} against a negative`);
  }
  passes("| Costs | 4.2¢ |\nCosts: 4.2¢\nLuck cost $0.42.", minus);
  for (const t of [
    "EV is negative by 4.2¢.",
    "Net EV is negative: about 4.2¢ per contract.",
    "Net EV is negative: $0.42 in total.",
  ]) {
    passes(t, minus);
    assert.equal(fails(t, plus).length, 1, `${t} against a positive`);
  }
});
