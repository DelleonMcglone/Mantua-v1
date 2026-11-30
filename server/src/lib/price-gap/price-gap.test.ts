import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { EvWithCapacity } from "../ev/expected-value.ts";
import { summarize, tradesAt, verdict, type Summary } from "./measures.ts";
import { renderPriceGap } from "./render.ts";
import { coverage, priceGapReport } from "./report.ts";
import {
  consensusFresh,
  eligibleSides,
  pickTrade,
  sideOf,
  type GameAtDecision,
  type Side,
  type SideFigures,
} from "./rule.ts";

const MIN = 60_000;
const AS_OF = 1_800_000_000_000;

// A side bought at 0.50 with 0.0125 charged (the 0.05 taker fee at 0.50), worth 0.53 to the consensus:
// net edge 0.53 − 0.50 − 0.0125 = 0.0175.
const figures = (over: Partial<SideFigures> = {}): SideFigures => ({
  payoutProbability: 0.53,
  averageFill: 0.5,
  bestAsk: 0.5,
  filledContracts: 10,
  complete: true,
  charged: 0.0125,
  netEdge: 0.0175,
  usableDepth: 400,
  capacity: 120,
  consensusAsOf: AS_OF - 5 * MIN,
  bookReceivedAt: AS_OF - MIN,
  ...over,
});
const side = (
  team: "home" | "away",
  over: Partial<SideFigures> = {},
  more: Partial<Side> = {},
): Side => ({
  contractId: `${team}-token`,
  team,
  book: "fresh",
  eval: { evaluable: true, ...figures(over) },
  settlementPayout: 1,
  closingPayoutProbability: 0.54,
  venueCloseMid: 0.52,
  topMoved: false,
  ...more,
});
const game = (
  id: string,
  sides: Side[],
  consensusAsOf: number | null = AS_OF - 5 * MIN,
): GameAtDecision => ({
  gameId: id,
  kickoffMs: AS_OF + 60 * MIN,
  decision: "kickoff − 1 h",
  asOf: AS_OF,
  consensusAsOf,
  sides,
});

void describe("price-gap rule (pre-registration sections 3 to 5)", () => {
  void it("trades a side whose net edge reaches the threshold, and not one below it", () => {
    const g = game("g1", [side("home"), side("away", { netEdge: -0.04 })]);
    assert.equal(pickTrade(g, 0.01)?.team, "home");
    assert.equal(pickTrade(g, 0.0175)?.team, "home");
    assert.equal(pickTrade(g, 0.02), null);
  });
  void it("takes one trade per game: the larger net edge, the home side when equal", () => {
    const g = game("g1", [side("away", { netEdge: 0.03 }), side("home", { netEdge: 0.02 })]);
    assert.equal(pickTrade(g, 0.01)?.team, "away");
    const tie = game("g2", [side("away"), side("home")]);
    assert.equal(pickTrade(tie, 0.01)?.team, "home");
  });
  void it("leaves out a consensus more than 90 minutes older than the decision time", () => {
    const old = AS_OF - 91 * MIN;
    const g = game("g1", [side("home", { consensusAsOf: old })], old);
    assert.equal(consensusFresh(g), false);
    assert.equal(eligibleSides(g).length, 0);
    assert.equal(pickTrade(g, 0), null);
    const edge = AS_OF - 90 * MIN;
    assert.equal(consensusFresh(game("g2", [], edge)), true);
    assert.equal(
      eligibleSides(game("g2", [side("home", { consensusAsOf: edge })], edge)).length,
      1,
    );
  });
  void it("needs all 10 contracts filled and Task 017's usable depth of at least 10", () => {
    assert.equal(
      pickTrade(game("a", [side("home", { complete: false, filledContracts: 6 })]), 0),
      null,
    );
    assert.equal(pickTrade(game("b", [side("home", { usableDepth: 9 })]), 0), null);
    assert.equal(pickTrade(game("c", [side("home", { usableDepth: 10 })]), 0)?.team, "home");
  });
  void it("never trades a side that could not be evaluated", () => {
    const stale: Side = {
      ...side("home"),
      book: "stale",
      eval: { evaluable: false, reason: "stale order book: feed_not_confirmed" },
    };
    assert.equal(pickTrade(game("g1", [stale]), 0), null);
  });
  void it("reads its figures off an expected_value result and nothing else", () => {
    const ev = {
      evaluable: true,
      payout: { probability: 0.53 },
      price: { averagePrice: 0.5, topOfBook: 0.5, filled: 10, complete: true },
      netEv: { perContract: 0.0175 },
      costs: { components: [] },
      capacity: { usableDepth: 400, capacity: { central: 120 } },
      sources: { probabilityAsOf: AS_OF - 5 * MIN, bookReceivedAt: AS_OF - MIN },
    } as unknown as EvWithCapacity;
    assert.deepEqual(sideOf(ev, 0.0125), { evaluable: true, ...figures() });
    assert.deepEqual(sideOf(null, 0), { evaluable: false, reason: "unknown contract or game" });
    const not = { evaluable: false, reason: "market closed" } as unknown as EvWithCapacity;
    assert.deepEqual(sideOf(not, 0), { evaluable: false, reason: "market closed" });
    const noCosts = { ...ev, netEv: null } as unknown as EvWithCapacity;
    assert.deepEqual(sideOf(noCosts, 0), { evaluable: false, reason: "no cost estimate" });
  });
});

void describe("price-gap measures (pre-registration section 6)", () => {
  // stake 0.5125 a contract. A winner returns (1 − 0.5125) / 0.5125; a loser −1.
  const WIN = (1 - 0.5125) / 0.5125;
  const games = [
    game("w1", [side("home")]),
    game("w2", [side("home")]),
    game("l1", [side("home", {}, { settlementPayout: 0, topMoved: true })]),
    game("none", [side("home", { netEdge: 0.005 })]),
  ];
  void it("profit is the settlement payout less the fill and what was charged, per dollar staked", () => {
    const trades = tradesAt(games, 0.01);
    assert.equal(trades.length, 3);
    assert.ok(Math.abs((trades[0]?.stake ?? 0) - 0.5125) < 1e-12);
    assert.ok(Math.abs((trades[0]?.perDollar ?? 0) - WIN) < 1e-12);
    assert.equal(trades[2]?.perDollar, -1);
  });
  void it("closing-line value is the closing payout probability less the stake; venue close is against the fill", () => {
    const t = tradesAt(games, 0.01).at(0);
    assert.ok(Math.abs((t?.closingLineValue ?? 0) - (0.54 - 0.5125)) < 1e-12);
    assert.ok(Math.abs((t?.venueClose ?? 0) - 0.02) < 1e-12);
    const without = tradesAt(
      [game("x", [side("home", {}, { closingPayoutProbability: null, venueCloseMid: null })])],
      0.01,
    ).at(0);
    assert.deepEqual([without?.closingLineValue, without?.venueClose], [null, null]);
  });
  void it("summarizes: mean per dollar with a seeded interval, pooled return, share paid, capacity", () => {
    const s = summarize(tradesAt(games, 0.01), 0.01);
    assert.equal(s.trades, 3);
    assert.equal(s.perDollar.mean, Math.round(((2 * WIN - 1) / 3) * 10_000) / 10_000);
    assert.ok(s.perDollar.ci95 !== null && s.perDollar.ci95.lo <= s.perDollar.ci95.hi);
    // pooled: (2 × 0.4875 − 0.5125) / (3 × 0.5125)
    assert.equal(s.pooledPerDollar, Math.round(((2 * 0.4875 - 0.5125) / 1.5375) * 10_000) / 10_000);
    assert.equal(s.paidShare, 0.6667);
    assert.equal(s.meanNetEdge, 0.0175);
    assert.equal(s.capacityContracts, 360);
    assert.equal(s.stakedUsd, 15.375);
    assert.equal(s.topMovedTrades, 1);
    assert.equal(s.perDollarBookCurrent.n, 2);
    assert.deepEqual(
      summarize(tradesAt(games, 0.01), 0.01),
      s,
      "the same seed gives the same interval",
    );
  });
  void it("a lower threshold only adds trades", () => {
    assert.equal(tradesAt(games, 0).length, 4);
    assert.equal(tradesAt(games, 0.02).length, 0);
    assert.equal(summarize([], 0.02).perDollar.ci95, null);
  });
});

void describe("price-gap verdict (pre-registration section 7)", () => {
  const s = (trades: number, lo: number, hi: number): Summary => ({
    ...summarize([], 0.01),
    trades,
    perDollar: { n: trades, mean: (lo + hi) / 2, ci95: { lo, hi } },
  });
  void it("is interim below 100 trades at either decision time, whatever the intervals say", () => {
    assert.equal(
      verdict([s(99, 0.2, 0.6), s(400, 0.2, 0.6)], "first").status,
      "interim, no verdict",
    );
    assert.equal(verdict([s(0, 0, 0), s(3, 0.5, 0.9)], null).status, "interim, no verdict");
  });
  void it("gives no verdict unless a reading is asked for by name", () => {
    const v = verdict([s(120, 0.2, 0.6), s(150, 0.1, 0.5)], null);
    assert.equal(v.status, "interim, no verdict");
    assert.match(v.note, /first reading/);
    assert.match(verdict([s(300, 0.2, 0.6), s(300, 0.1, 0.5)], null).note, /final reading/);
  });
  void it("an edge needs the interval wholly above zero at both decision times", () => {
    assert.equal(verdict([s(100, 0.01, 0.6), s(100, 0.02, 0.5)], "first").status, "edge");
    assert.equal(verdict([s(100, 0.01, 0.6), s(100, -0.01, 0.5)], "first").status, "not shown yet");
    assert.equal(verdict([s(100, 0, 0.6), s(100, 0.02, 0.5)], "first").status, "not shown yet");
  });
  void it("a loss is the interval wholly below zero at either decision time", () => {
    assert.equal(
      verdict([s(100, 0.01, 0.6), s(100, -0.5, -0.01)], "first").status,
      "loss: the rule is rejected",
    );
  });
  void it("the final reading needs 300 trades and ends the test", () => {
    assert.equal(
      verdict([s(299, 0.1, 0.2), s(300, 0.1, 0.2)], "final").status,
      "interim, no verdict",
    );
    assert.equal(
      verdict([s(300, -0.1, 0.2), s(300, 0.1, 0.2)], "final").status,
      "no reproducible edge shown",
    );
    assert.equal(verdict([s(300, 0.1, 0.2), s(300, 0.1, 0.2)], "final").status, "edge");
  });
});

void describe("price-gap report", () => {
  const stale: Side = {
    ...side("away"),
    book: "stale",
    eval: { evaluable: false, reason: "stale order book: feed_not_confirmed" },
  };
  const none: Side = {
    ...side("home"),
    book: "none",
    eval: { evaluable: false, reason: "no order book at as_of" },
  };
  const games = [
    game("g1", [side("home"), side("away", { netEdge: -0.04 })]),
    game("g2", [side("home", { netEdge: -0.01 }), stale]),
    game("g3", [none, { ...none, team: "away" }], null),
  ];
  void it("counts what could be evaluated and why not", () => {
    const c = coverage("kickoff − 1 h", games);
    assert.deepEqual(
      [
        c.settled,
        c.storedBook,
        c.freshBook,
        c.consensus,
        c.consensusWithinLimit,
        c.eligible,
        c.fillable,
      ],
      [3, 2, 2, 2, 2, 2, 2],
    );
    assert.deepEqual(c.notEvaluable, {
      "stale order book: feed_not_confirmed": 1,
      "no order book at as_of": 2,
    });
    assert.deepEqual(c.bestNetEdge, { games: 2, min: -0.01, median: 0.0038, max: 0.0175 });
  });
  void it("assembles both decision times, is interim on a small sample and prints no price", () => {
    const r = priceGapReport(
      { kickedOff: 5, byDecision: [[], games] },
      "abc123",
      "2026-11-29T00:00:00.000Z",
      null,
    );
    assert.equal(r.notSettledYet, 2);
    assert.equal(r.eligibleAtBoth, 0);
    assert.deepEqual(
      r.results.map((d) => d.primary.trades),
      [0, 1],
    );
    assert.equal(r.verdict.status, "interim, no verdict");
    const md = renderPriceGap(r);
    assert.match(md, /Interim, no verdict/);
    assert.match(md, /abc123/);
    assert.match(md, /kickoff − 24 h/);
    assert.ok(!md.includes("0.5000"), "no fill price in the committed report");
  });
});
