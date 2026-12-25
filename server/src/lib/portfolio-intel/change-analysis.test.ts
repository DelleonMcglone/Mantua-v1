import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeChangeInjected,
  applyChange,
  type InjectedAnalysisInput,
} from "./change-analysis.ts";
import { EVENTS, POLICY_LIMITS, analysisInput, event, pos } from "./intel-fake.ts";

const held = [
  pos({ id: "h-b1", eventId: "b1", outcome: "home", costUsd: 55 }),
  pos({ id: "h-h1", eventId: "h1", outcome: "home", costUsd: 50 }),
];
const base = (over: Partial<InjectedAnalysisInput> = {}): InjectedAnalysisInput => ({
  accountType: "paper",
  capitalUsd: 10_000,
  current: held,
  change: { add: [], reduce: [] },
  events: EVENTS,
  limits: POLICY_LIMITS,
  ...over,
});
const done = (i: InjectedAnalysisInput) => {
  const a = analyzeChangeInjected(analysisInput(i));
  if (!a.ok) throw new Error(a.reason);
  return a;
};
const topic = (a: ReturnType<typeof done>, t: string) => {
  const x = a.tradeoffs.find((k) => k.topic === t);
  if (!x) throw new Error(`no tradeoff on ${t}`);
  return x;
};

void test("an offsetting position lowers the worst case and costs expected value", () => {
  const hedge = pos({ id: "new", eventId: "b1", outcome: "away", venue: "kalshi", costUsd: 46 });
  const a = done(base({ change: { add: [hedge], reduce: [] } }));
  // b1: home pays 100 − 101, away pays 100 − 101: one dollar lost either way, instead of 55
  assert.equal(a.current.tail.worstCaseLossUsd, 105);
  assert.equal(a.proposed.tail.worstCaseLossUsd, 51);
  assert.equal(a.change.worstCaseLossUsd, -54);
  assert.deepEqual(a.proposed.hedges, [
    {
      eventId: "b1",
      costUsd: 101,
      worstLossUsd: 1,
      hedgedShare: 0.9901,
      lockedPnlUsd: -1,
      sameRiskOnVenues: [],
    },
  ]);
  assert.equal(topic(a, "worst case").direction, "better");
  assert.match(topic(a, "worst case").text, /goes from \$105 to \$51 \(0\.5% of capital\)/);
  assert.equal(topic(a, "hedging").direction, "better");
  assert.match(
    topic(a, "hedging").text,
    /1 event\(s\) hold offsetting positions after the change \(b1\), 0 before/,
  );
  assert.equal(topic(a, "tail loss").direction, "better");
  // the hedge was bought one dollar over fair: at market prices that dollar is the whole expected change
  assert.equal(a.change.expectedPnlAtMarketUsd, -1);
  assert.equal(topic(a, "expected value").direction, "worse");
  assert.match(topic(a, "expected value").text, /there is no approved signal/);
});

void test("the same outcome on a second venue adds to one risk and is said so", () => {
  const dup = pos({ id: "new", eventId: "b1", outcome: "home", venue: "kalshi", costUsd: 56 });
  const a = done(base({ change: { add: [dup], reduce: [] } }));
  assert.equal(a.proposed.concentration.events, 2);
  assert.ok(a.proposed.concentration.largestShare > a.current.concentration.largestShare);
  assert.equal(a.proposed.concentration.largestEvent, "b1");
  assert.equal(topic(a, "concentration").direction, "worse");
  assert.ok(a.proposed.concentration.effectiveBets < a.current.concentration.effectiveBets);
  assert.deepEqual(a.proposed.hedges[0].sameRiskOnVenues, ["kalshi", "polymarket"]);
  assert.match(topic(a, "hedging").text, /same outcome on more than one venue \(b1\)/);
  assert.equal(topic(a, "hedging").direction, "unchanged");
  assert.equal(topic(a, "worst case").direction, "worse");
  assert.deepEqual(
    a.proposed.concentration.byVenue.map((v) => v.name),
    ["polymarket", "kalshi"],
  );
});

void test("no action is the current portfolio, and an empty change changes nothing", () => {
  const a = done(base());
  assert.deepEqual(a.noAction, a.current);
  assert.deepEqual(a.proposed, a.current);
  assert.equal(a.noActionIsCurrent, true);
  assert.ok(
    a.tradeoffs.every((t) => t.direction === "unchanged"),
    JSON.stringify(a.tradeoffs.map((t) => [t.topic, t.direction])),
  );
  assert.deepEqual(a.change, {
    added: 0,
    reduced: 0,
    addedCostUsd: 0,
    badWeekLossUsd: 0,
    worstCaseLossUsd: 0,
    expectedPnlAtMarketUsd: 0,
  });
  assert.deepEqual(
    a.tradeoffs.map((t) => t.topic),
    [
      "expected value",
      "tail loss",
      "worst case",
      "concentration",
      "hedging",
      "drawdown",
      "uncertainty",
    ],
  );
});

void test("the stress scenarios are exact outcomes of the events", () => {
  const ps = [
    pos({ id: "s1", eventId: "g1", outcome: "home", costUsd: 60 }),
    pos({ id: "s2", eventId: "m1", outcome: "draw", costUsd: 27 }),
    pos({ id: "s3", eventId: "b1", outcome: "away", costUsd: 45 }),
  ];
  const a = done(base({ current: ps }));
  const by = Object.fromEntries(a.current.stress.map((s) => [s.scenario, s.pnlUsd]));
  assert.deepEqual(by, {
    // g1 home +40, m1 home −27, b1 home −45
    "home sides win": -32,
    // g1 away −60, m1 away −27, b1 away +55
    "away sides win": -32,
    // g1 home (0.6) +40, m1 home (0.45) −27, b1 home (0.55) −45
    "favourites win": -32,
    // g1 away −60, m1 draw (0.27) +73, b1 away +55
    upsets: 68,
    // m1 drawn +73; g1 and b1 at their expected P&L of 0
    draws: 73,
    // g1 is the largest loss: −60; the others at 0
    "largest event fails": -60,
    "worst case": -132,
  });
  assert.equal(by["worst case"], -a.current.tail.worstCaseLossUsd);
  assert.equal(a.current.stress.at(-1)?.pctOfCapital, -0.0132);
});

void test("drawdown is read against the risk policy's own response levels", () => {
  const big = [
    pos({ id: "d1", eventId: "g1", outcome: "away", contracts: 2500, costUsd: 1000 }),
    pos({ id: "d2", eventId: "g2", outcome: "home", contracts: 2000, costUsd: 1000 }),
    pos({ id: "d3", eventId: "h1", outcome: "home", contracts: 2400, costUsd: 1200 }),
  ];
  const a = done(base({ current: big, peakEquityUsd: 10_400 }));
  // 400 under the peak already
  assert.equal(a.current.drawdown.nowPct, 0.0385);
  assert.equal(a.current.tail.worstCaseLossUsd, 3200);
  assert.equal(a.current.drawdown.afterWorstCasePct, 0.3462);
  assert.equal(a.current.drawdown.responseAfterWorstCase, "stop_actionable (at 30%)");
  assert.equal(a.current.tail.badWeekLossUsd, 3200);
  // taking two of them off leaves a bad week that reaches only the first response
  const cut = done(
    base({
      current: big,
      peakEquityUsd: 10_400,
      change: {
        add: [],
        reduce: [
          { positionId: "d1", contracts: 2500 },
          { positionId: "d2", contracts: 2000 },
        ],
      },
    }),
  );
  assert.equal(cut.proposed.tail.badWeekLossUsd, 1200);
  assert.equal(cut.proposed.drawdown.afterBadWeekPct, 0.1538);
  assert.equal(cut.proposed.drawdown.responseAfterBadWeek, "reduce_kelly (at 10%)");
  assert.equal(topic(cut, "drawdown").direction, "better");
  assert.match(
    topic(cut, "drawdown").text,
    /15\.38% below its peak \(34\.62% as it is now\)\. That could reach the risk policy's response reduce_kelly \(at 10%\)\. Whether it does depends on the peak/,
  );
  assert.match(
    topic(cut, "expected value").text,
    /What a reduction would sell for is not included/,
  );
  // a small portfolio reaches no response
  assert.equal(done(base()).current.drawdown.responseAfterWorstCase, null);
  assert.match(
    topic(done(base()), "drawdown").text,
    /reaches none of the risk policy's drawdown responses/,
  );
});

void test("a partial reduction keeps the rest at its share of the cost", () => {
  const r = applyChange(held, { add: [], reduce: [{ positionId: "h-b1", contracts: 40 }] });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(
    r.positions.map((p) => [p.id, p.contracts, p.costUsd]),
    [
      ["h-b1", 60, 33],
      ["h-h1", 100, 50],
    ],
  );
});

void test("uncertainty is carried into the comparison, and unusable inputs are refused", () => {
  const withUnknown = done(
    base({
      events: [...EVENTS, event("u1", "epl", null)],
      change: { add: [pos({ id: "new", eventId: "u1", costUsd: 30 })], reduce: [] },
    }),
  );
  assert.equal(topic(withUnknown, "expected value").direction, "not comparable");
  assert.equal(topic(withUnknown, "uncertainty").direction, "worse");
  assert.match(
    topic(withUnknown, "uncertainty").text,
    /cannot be simulated \(u1: no outcome probabilities\)/,
  );
  // the unknown event is carried at a total loss
  assert.equal(withUnknown.change.worstCaseLossUsd, 30);
  assert.equal(withUnknown.change.badWeekLossUsd, 30);
  const refusals: [Partial<InjectedAnalysisInput>, RegExp][] = [
    [
      { change: { add: [pos({ id: "x", accountType: "live", accountId: "live-1" })], reduce: [] } },
      /paper and live are never combined/,
    ],
    [{ capitalUsd: 0 }, /capital is not a positive dollar amount/],
    [
      { change: { add: [], reduce: [{ positionId: "nope", contracts: 1 }] } },
      /not a held position/,
    ],
    [{ change: { add: [], reduce: [{ positionId: "h-b1", contracts: 500 }] } }, /cannot take 500/],
    [{ change: { add: [held[0]], reduce: [] } }, /already a held position/],
  ];
  for (const [over, why] of refusals) {
    const a = analyzeChangeInjected(analysisInput(base(over)));
    assert.equal(a.ok, false);
    assert.match(a.reason, why);
    assert.equal(a.executable, false);
  }
});

void test("the analysis is replayable plain data marked advisory", () => {
  const i = base({
    change: { add: [pos({ id: "new", eventId: "m1", outcome: "draw", costUsd: 28 })], reduce: [] },
  });
  const a = done(i);
  assert.equal(JSON.stringify(a), JSON.stringify(done(i)));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  assert.equal(a.kind, "advisory");
  assert.equal(a.executable, false);
  assert.match(a.note, /Nothing here places, prepares or approves a trade/);
  // every sentence's figures are the result's own
  assert.ok(topic(a, "tail loss").text.includes(`$${String(a.proposed.tail.badWeekLossUsd)}`));
  assert.ok(topic(a, "worst case").text.includes(`$${String(a.proposed.tail.worstCaseLossUsd)}`));
});
