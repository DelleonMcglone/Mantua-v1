import assert from "node:assert/strict";
import test from "node:test";
import { LEAGUE_REGISTRY } from "../schedule/registry.ts";
import { level } from "../venue-data/units.ts";
import {
  calibration,
  gameRisk,
  label,
  liquidity,
  moneyline,
  type Result,
  type Holding,
  type DepthQuote,
} from "./sport-metrics.ts";

for (const league of LEAGUE_REGISTRY) {
  const market = moneyline(league.leagueId);
  const soccer = league.sportId === "soccer";
  test(`${league.leagueId} labels use the league's payout rules and observation cutoff`, () => {
    const final: Result = {
      source: "fixture",
      providerEventId: "g",
      homeScore: 2,
      awayScore: 1,
      status: "final",
      finalDetail: null,
      ruleHash: market.ruleHash,
      stale: false,
      availableAt: 200,
    };
    const decide = (over: Partial<Result>) => label(market, { ...final, ...over }, 100, 200);
    assert.equal(decide({}), 0);
    assert.equal(decide({ awayScore: 3 }), 1);
    assert.equal(
      decide({ awayScore: 2 }),
      soccer ? 2 : league.leagueId === "nfl" ? "void" : "wait",
    );
    assert.equal(decide({ finalDetail: soccer ? "AET" : "Final/OT" }), soccer ? "wait" : 0);
    assert.equal(decide({ status: "postponed" }), "void");
    assert.equal(decide({ status: "cancelled", stale: true }), "wait");
    assert.equal(decide({ status: "in_progress" }), "wait");
    assert.equal(decide({ availableAt: 201 }), "wait");
    assert.equal(decide({ availableAt: 99 }), "wait");
    assert.equal(decide({ ruleHash: "different" }), "wait");
    assert.equal(market.sides.length, soccer ? 3 : 2);
  });
}

test("fixed bins preserve sample size, empty evidence and per-outcome losses", () => {
  const scored = calibration([
    { p: 0.75, y: 1 },
    { p: 0.25, y: 0 },
  ]);
  assert.equal(scored.brier, 0.0625);
  assert.equal(scored.ece, 0.25);
  assert.equal(scored.logLoss.value, -Math.log(0.75));
  assert.ok(scored.bins.every((b) => b.small && b.ci));
  assert.equal(calibration([]).ece, null);
  assert.equal(calibration([]).brier, null);
});

test("depth walks capture partial fills but exclude stale, future, mismatched and crossed books", () => {
  const market = moneyline("nba");
  const bid = level("0.40", "10");
  const ask = level("0.42", "4");
  assert.ok(bid && ask);
  const quote: DepthQuote = {
    source: "fixture",
    eventId: "g",
    side: 0,
    contractId: "home",
    ruleHash: market.ruleHash,
    venueTs: 90,
    receivedAt: 99,
    book: { bids: [bid], asks: [ask] },
  };
  const measure = (changes: Partial<DepthQuote>) =>
    liquidity({ ...quote, ...changes }, market, 100, 10, 5);
  const result = measure({});
  assert.equal(result.state, "partial");
  assert.equal(result.filled, 4);
  assert.equal(result.usable, 2);
  assert.equal(result.averageBeforeFees, 0.42);
  assert.equal(result.spread, 0.02);
  assert.equal(measure({ venueTs: 89 }).state, "stale");
  assert.equal(measure({ receivedAt: 101 }).state, "unavailable");
  assert.equal(measure({ side: 2 }).state, "unmatched");
  assert.equal(measure({ book: { bids: [ask], asks: [bid] } }).state, "crossed");
  assert.equal(measure({ book: { bids: [], asks: [] } }).state, "empty");
  assert.equal(measure({ book: { bids: [], asks: [ask, ask] } }).state, "invalid");
});

test("same-game payout enumeration preserves a soccer draw, void refund and account isolation", () => {
  const market = moneyline("epl");
  const holding = (side: number): Holding => ({
    contractId: String(side),
    accountType: "paper",
    accountId: "a",
    contracts: 10,
    cost: 4,
    ruleHash: market.ruleHash,
    gameId: "g",
    voidRefund: 0.4,
    side,
    openedAt: 1,
    pending: false,
    stale: false,
  });
  const risk = (...p: Holding[]) => gameRisk(market, "g", 10, p);
  assert.deepEqual(risk(holding(0), holding(1)), {
    cost: 8,
    staleCost: 0,
    pnlByWinner: [2, 2, -8],
    voidPnl: 0,
    lossBound: 8,
  });
  assert.equal(risk(holding(0), holding(1), holding(2)).lossBound, 2);
  assert.equal(risk({ ...holding(0), stale: true }).staleCost, 4);
  for (const change of [
    { openedAt: 11 },
    { accountType: "live" as const },
    { pending: true },
    { side: 3 },
    { cost: NaN },
    { ruleHash: "other" },
  ])
    assert.throws(() => risk(holding(0), { ...holding(1), ...change }), /Incompatible/);
  assert.throws(() => moneyline("unknown"), /Unsupported/);
});
