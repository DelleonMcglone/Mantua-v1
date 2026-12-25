/**
 * Plan B2 — the change analysis worked out a second time without its code:
 * two games that go wrong together, from the two-dimensional normal
 * distribution itself; the bases losses are measured on; and each reason
 * the ledger's view and the analysis are not shown together. The same on
 * stored data is in `../preview/portfolio-change-figures-db.test.ts`.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { inverseNormal } from "../scenarios/gaussian.ts";
import { analyzeChangeInjected, type InjectedAnalysisInput } from "./change-analysis.ts";
import { paperNotes, viewProblem } from "./change-report.ts";
import { analysisInput, event, model, POLICY_LIMITS, pos } from "./intel-fake.ts";

const run = (over: Partial<InjectedAnalysisInput>) => {
  const a = analyzeChangeInjected(
    analysisInput({
      accountType: "paper",
      capitalUsd: 10_000,
      current: [],
      change: { add: [], reduce: [] },
      events: [event("g1", "nfl", [0.8, 0.2]), event("g2", "nfl", [0.75, 0.25])],
      limits: POLICY_LIMITS,
      ...over,
    }),
  );
  assert.ok(a.ok, a.ok ? "" : a.reason);
  return a;
};
const density = (z: number) => Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
/** P(both away sides win) when the games' hidden normals have correlation rho: summed over a fine grid. */
function bothAway(cutA: number, cutB: number, rho: number): number {
  const s = Math.sqrt(1 - rho * rho);
  const step = 0.02;
  let p = 0;
  for (let x = cutA + step / 2; x < 7; x += step)
    for (let e = (cutB - rho * x) / s + step / 2; e < 9; e += step)
      p += density(x) * density(e) * step * step;
  return p;
}

void test("two games that go wrong together: the bad week, its average and the chance of a loss", () => {
  // home wins pay 100 for 80 and 100 for 70
  const held = [
    pos({ id: "a", eventId: "g1", costUsd: 80 }),
    pos({ id: "b", eventId: "g2", costUsd: 70 }),
  ];
  const seen: number[] = [];
  for (const rho of [0, 0.6]) {
    const both = bothAway(inverseNormal(0.8), inverseNormal(0.75), rho);
    const a = run({ current: held, models: new Map([["nfl", model(rho)]]) }).current;
    // each result: +50, −50 (first lost), −70 + 20 = −50 (second lost), −150
    const pLoss = 0.2 + 0.25 - both;
    assert.ok(Math.abs(a.risk.probabilityOfLoss - pLoss) < 0.012, String(rho));
    if (rho === 0) assert.ok(Math.abs(both - 0.05) < 1e-3);
    const tail = (Math.min(both, 0.05) * 150 + Math.max(0.05 - both, 0) * 50) / 0.05;
    assert.ok(Math.abs(a.tail.expectedShortfallUsd - tail) < 6, `${String(rho)} ${String(tail)}`);
    if (rho > 0) {
      assert.ok(both > 0.1);
      assert.equal(a.tail.badWeekLossUsd, 150);
      assert.equal(a.tail.badWeekLossPct, 0.015);
      assert.equal(a.drawdown.afterBadWeekPct, 0.015);
    }
    assert.equal(a.tail.worstCaseLossUsd, 150);
    assert.equal(a.risk.expectedPnlAtMarketUsd, 5);
    assert.equal(a.concentration.largestShare, 0.5333);
    assert.equal(a.concentration.effectiveBets, 1.9912);
    seen.push(pLoss);
  }
  assert.ok(seen[1] < seen[0]);
});

void test("a loss from cost is never taken from an equity at today's value", () => {
  const of = (costUsd: number, valueUsd: number, cash: number) =>
    run({
      capitalUsd: cash + valueUsd,
      peakEquityUsd: 10_000,
      current: [pos({ id: "x", eventId: "g2", contracts: 1000, costUsd, valueUsd })],
    }).current;
  // paid 950 of 10,000, worth 477.51 now: losing it leaves 9,050
  const down = of(950, 477.51, 9050);
  assert.equal(down.drawdown.nowPct, 0.0472);
  assert.equal(down.drawdown.afterBadWeekPct, 0.095);
  assert.equal(down.drawdown.afterWorstCasePct, 0.095);
  assert.equal(down.drawdown.responseAfterBadWeek, null);
  assert.deepEqual([down.tail.badWeekLossPct, down.tail.worstCaseLossPct], [0.095, 0.095]);
  assert.equal(down.stress.at(-1)?.pctOfCapital, -0.095);
  // paid 100, worth 955.01 now: the peak is today's 10,855.01, and losing it leaves 9,900
  const up = of(100, 955.01, 9900);
  assert.deepEqual([up.drawdown.nowPct, up.drawdown.afterBadWeekPct], [0, 0.088]);
});

void test("a purchase and what is taken off leave the measure what it is", () => {
  const held = pos({ id: "x", eventId: "g1", contracts: 100, costUsd: 95, valueUsd: 49 });
  const add = pos({ id: "n", eventId: "g2", contracts: 10, costUsd: 5.125 });
  const a = run({
    capitalUsd: 9954,
    current: [held],
    change: { add: [add], reduce: [{ positionId: "x", contracts: 50 }] },
  });
  assert.equal(a.current.settledBaseUsd, 10_000);
  // half was sold at today's 24.50 for the 47.50 paid: 23 are gone whatever the games do
  assert.equal(a.proposed.settledBaseUsd, 9977);
  assert.equal(a.proposed.risk.costUsd, 52.63);
});

void test("many small costs are added before they are rounded, in every column", () => {
  const held = Array.from({ length: 8 }, (_x, k) =>
    pos({ id: `s${String(k)}`, contractId: `s${String(k)}`, contracts: 3, costUsd: 1.3965 }),
  );
  const a = run({ current: held });
  assert.equal(a.current.risk.costUsd, 11.17);
  assert.deepEqual(a.proposed, a.current);
  assert.equal(a.current.tail.worstCaseLossUsd, 11.17);
});

void test("more of a contract already held is not another contract", () => {
  const x = pos({ id: "x" });
  const a = run({ current: [x], change: { add: [{ ...x, id: "proposed:x" }], reduce: [] } });
  assert.deepEqual([a.current.contracts, a.proposed.contracts], [1, 1]);
});

void test("the tail sentence says conservative only when a cautious correlation was used", () => {
  const current = [pos({ id: "a", eventId: "g1" }), pos({ id: "b", eventId: "g2" })];
  const said = (models: InjectedAnalysisInput["models"]) =>
    run({ current, ...(models ? { models } : {}) }).tradeoffs.find((t) => t.topic === "tail loss")
      ?.text ?? "";
  assert.doesNotMatch(said(new Map([["nfl", model(0)]])), /conservative/);
  assert.match(said(undefined), /conservative correlation/);
});

type View = Parameters<typeof viewProblem>[0];
const view = (over: Record<string, unknown> = {}): View =>
  ({
    ok: true,
    partsSumExactly: true,
    reconciled: true,
    warnings: ["w"],
    staleMarks: [],
    equityUsd: 100,
    open: { positions: 1, costUsd: 40, valueUsd: 30, unrealizedUsd: -10 },
    pendingSettlement: { positions: 0, costUsd: 0, valueUsd: 0 },
    positions: [],
    ...over,
  }) as unknown as View;

void test("each reason the ledger and the analysis are not shown together", () => {
  const used = { capitalUsd: 100, costUsd: 40 };
  assert.equal(viewProblem(view(), used), null);
  for (const [v, u, why] of [
    [view({ partsSumExactly: false }), used, /does not reconcile: w/],
    [view({ reconciled: false }), used, /does not reconcile: w/],
    [view({ staleMarks: [{}] }), used, /1 position\(s\) have no current price/],
    [
      view({ pendingSettlement: { positions: 1, costUsd: 0, valueUsd: 0 }, staleMarks: [{}] }),
      used,
      /closed or settled/,
    ],
    [view(), { ...used, capitalUsd: 100.02 }, /not the ones the analysis used/],
    [view(), { ...used, costUsd: 40.02 }, /not the ones the analysis used/],
  ] as const)
    assert.match(viewProblem(v, u) ?? "", why);
});

void test("notes are said only when they apply", () => {
  const none = { buys: 0, sells: 0, reservedUsd: 0, archivedUsd: 0 };
  const replay = { accounts: 0, equityUsd: 0 };
  const archived = { positions: 0, valueUsd: 0 };
  const missing = { orders: 0, usd: 0, archived: 0 };
  assert.deepEqual(paperNotes({ view: view(), working: none, missing, replay, archived }), []);
  const said = paperNotes({
    view: view({ positions: [{ liquidity: "partly exitable" }, { liquidity: "exitable now" }] }),
    working: { buys: 2, sells: 1, reservedUsd: 45, archivedUsd: 15 },
    missing: { orders: 2, usd: 12.001, archived: 1 },
    replay: { accounts: 1, equityUsd: 60 },
    archived: { positions: 2, valueUsd: 30 },
  });
  assert.equal(said.length, 6);
  assert.match(said[0], /2 paper buy order\(s\).*\$45\.00 \(\$15\.00 of it in accounts a reset/);
  assert.match(said[0], /"Portfolio impact" section counts them.*the figures here do not/);
  assert.match(said[1], /2 ended paper buy.*up to \$12\.01 are in none/);
  assert.match(said[1], /still include the money for those of accounts in use\. 1 of the orders/);
  const note = (orders: number, of: number) =>
    paperNotes({
      view: view(),
      working: none,
      missing: { orders, usd: 40, archived: of },
      replay,
      archived,
    })[0];
  assert.match(note(1, 0), /cash, available cash and equity still include the money for them\./);
  assert.doesNotMatch(note(1, 0), /archived/);
  assert.match(note(2, 2), /neither is the money for them.*their cash is not counted/);
  assert.doesNotMatch(note(2, 2), /still include/);
  assert.match(said[2], /1 paper sell/);
  assert.match(said[3], /1 position\(s\) are only partly/);
  assert.match(said[4], /1 replay account\(s\) worth \$60\.00 of the \$100\.00/);
  assert.match(
    said[5],
    /^2 position\(s\) worth \$30\.00 now are held by accounts a reset archived/,
  );
});

void test("a fall just under a level never reads as the level it does not reach", () => {
  // 999 of 10,000 lost: 9.99%, under the policy's 10%
  const at = (lost: number) => {
    const a = run({ current: [pos({ id: "x", eventId: "g2", contracts: 5000, costUsd: lost })] });
    return a.tradeoffs.find((t) => t.topic === "drawdown")?.text ?? "";
  };
  assert.match(at(999), /9\.99% below its peak.*reaches none of the risk policy's/);
  assert.match(at(1000), /10% below its peak.*could reach the risk policy's response reduce_kelly/);
});
