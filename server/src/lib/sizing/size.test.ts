import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { paperPortfolio, type Position } from "./portfolio.ts";
import { sizeOne } from "./size.ts";
import { CAPITAL, opp, quoteAt, settings, T } from "./size-fake.ts";

const pf = (positions: Position[] = [], capital = CAPITAL) => paperPortfolio(capital, positions);
const held = (over: Partial<Position> = {}): Position => ({
  contractId: "other",
  gameId: "g9",
  teamKey: "nfl:KC",
  contracts: 100,
  costUsd: 0,
  openedAt: T - 30 * 86_400_000,
  ...over,
});

void describe("sizeOne — Kelly from the conservative probability (Task 018, hand-computed)", () => {
  void it("0.56 at the 25th percentile against 0.50: full Kelly 0.12, a quarter of it is 3% = $300 = 600 contracts", () => {
    const r = sizeOne(opp(), pf(), settings());
    assert.deepEqual([r.contracts, r.dollars, r.pctOfCapital, r.reason], [600, 300, 0.03, null]);
    assert.deepEqual(
      [r.chain?.conservativeProbability, r.chain?.fullKelly, r.chain?.fractionalKelly],
      [0.56, 0.12, 0.03],
    );
    assert.match(
      r.bindingLimit,
      /^sized by fractional Kelly \(0\.25 of Kelly at the 25th-percentile probability\)$/,
    );
  });
  void it("the central estimate (0.60 → 1,000 contracts) is shown for comparison only, with the 10th percentile (400)", () => {
    const r = sizeOne(opp(), pf(), settings());
    assert.deepEqual(r.sensitivity, { atCentralProbability: 1000, atTenthPercentile: 400 });
    assert.equal(sizeOne(opp(), pf(), settings({ conservativePercentile: 10 })).contracts, 400);
  });
  void it("risk at the size: net EV with its interval, the most that can be lost, and the chance of losing", () => {
    const r = sizeOne(opp(), pf(), settings());
    assert.ok(r.risk);
    assert.deepEqual(
      [r.risk.maxLossUsd, r.risk.probabilityOfLoss, r.risk.netEvUsd],
      [300, 0.4, 60],
    );
    assert.ok(
      Math.abs(r.risk.netEvInterval[0] - 0.05) < 1e-9 &&
        Math.abs(r.risk.netEvInterval[1] - 0.15) < 1e-9,
    );
    assert.equal(r.note, "A recommendation only: you decide. No order is placed or prepared.");
    assert.deepEqual(r.sources, { specVersion: 1, settingsVersion: 7 });
  });
  void it("the price rises with size, so the stake is recomputed at the proposed size until it is stable", () => {
    const o = opp({ at: quoteAt(0.0001) });
    const r = sizeOne(o, pf(), settings());
    const c = 0.5 + 0.0001 * r.contracts;
    // at the answer, a quarter Kelly at that price buys the answer (to within one step of the alternation)
    const implied = Math.floor((0.25 * ((0.56 - c) / (1 - c)) * CAPITAL) / c);
    assert.ok(
      r.contracts < 600 && Math.abs(implied - r.contracts) <= 2,
      `${String(r.contracts)} vs ${String(implied)}`,
    );
    assert.equal(o.at(r.contracts)?.label, "positive");
  });
  void it("never a size where net EV is not positive: it steps down until it is", () => {
    const strict = (size: number) => ({
      ...quoteAt()(size),
      label: size <= 350 ? ("positive" as const) : ("inconclusive" as const),
    });
    const r = sizeOne(opp({ at: strict }), pf(), settings());
    assert.deepEqual(
      [r.contracts, r.bindingLimit],
      [300, "reduced until net EV at the size is positive"],
    );
  });
});

void describe("sizeOne — zero first, each with its reason", () => {
  const zero = (o = opp(), s = settings(), p = pf()) => {
    const r = sizeOne(o, p, s);
    assert.equal(r.contracts, 0);
    return r.reason ?? "";
  };
  void it("every label but positive", () => {
    for (const label of [
      "inconclusive",
      "negative",
      "no approved signal",
      "not evaluable",
    ] as const)
      assert.equal(
        zero(opp({ at: quoteAt(0, { label }) })),
        `the EV label is "${label}": only "positive" is sized`,
      );
  });
  void it("liquidity: not tradeable; thin unless the owner enables it", () => {
    assert.equal(zero(opp({ liquidityLabel: "not tradeable" })), "the contract is not tradeable");
    assert.equal(
      zero(opp({ liquidityLabel: "thin" })),
      "thin liquidity, and thin contracts are not enabled in the settings",
    );
    assert.equal(
      sizeOne(opp({ liquidityLabel: "thin" }), pf(), settings({ allowThin: true })).contracts,
      600,
    );
    assert.equal(sizeOne(opp({ liquidityLabel: "adequate" }), pf(), settings()).contracts, 600);
  });
  void it("the settings' no-trades mode, with the version's reason", () => {
    assert.match(
      zero(opp(), { ...settings({ mode: "no_trades" }), reason: "no rule makes money" }),
      /^settings version 7 is set to no trades: no rule makes money$/,
    );
  });
  void it("net EV per dollar under the minimum; nothing evaluable at the minimum order", () => {
    assert.match(
      zero(opp(), settings({ minNetEvPerDollar: 0.5 })),
      /^net EV per dollar 0\.2 is under the minimum of 0\.5$/,
    );
    assert.equal(zero(opp({ at: () => null })), "not evaluable at the minimum order");
  });
  void it("zero or negative available capital", () => {
    assert.equal(zero(opp(), settings(), pf([], 0)), "no available capital");
    assert.equal(zero(opp(), settings(), pf([held({ costUsd: 12_000 })])), "no available capital");
  });
  void it("a very small edge: the stake rounds under the minimum order", () => {
    // p25 0.501: Kelly 0.002, a quarter 0.0005 → $0.50 on $1,000 → 1 contract
    const r = sizeOne(opp({ at: quoteAt(0, { p25: 0.501 }) }), pf([], 1_000), settings());
    assert.deepEqual(
      [r.contracts, r.reason],
      [0, "the size rounds to 1 contracts, under the minimum order of 5"],
    );
    assert.equal(r.chain?.fullKelly, 0.002);
  });
});

void describe("sizeOne — each cap, in order", () => {
  const bound = (r: ReturnType<typeof sizeOne>) => [r.contracts, r.bindingLimit];
  void it("conservative capacity (Task 017)", () => {
    assert.deepEqual(bound(sizeOne(opp({ conservativeCapacity: 340 }), pf(), settings())), [
      340,
      "limited by conservative capacity at 340 contracts",
    ]);
  });
  void it("the venue's maximum order and its position limit less what is held", () => {
    assert.deepEqual(bound(sizeOne(opp({ maxOrder: 200 }), pf(), settings())), [
      200,
      "limited by venue maximum order at 200 contracts",
    ]);
    const p = pf([held({ contractId: "c1", gameId: "g1", teamKey: "nfl:BUF", contracts: 100 })]);
    assert.deepEqual(bound(sizeOne(opp({ positionLimit: 250 }), p, settings())), [
      150,
      "limited by venue position limit at 150 contracts",
    ]);
  });
  void it("the owner's limits: per position, game, team, day, week and total NFL exposure, each less what is already there", () => {
    assert.deepEqual(bound(sizeOne(opp(), pf(), settings({ maxPctPerPosition: 0.02 }))), [
      400,
      "limited by maximum per position at 400 contracts",
    ]);
    const game = pf([held({ gameId: "g1", costUsd: 60 })]);
    assert.deepEqual(bound(sizeOne(opp(), game, settings({ maxPctPerGame: 0.01 }))), [
      80,
      "limited by maximum per game at 80 contracts",
    ]);
    const team = pf([held({ teamKey: "nfl:BUF", costUsd: 150 })]);
    assert.deepEqual(bound(sizeOne(opp(), team, settings({ maxPctPerTeam: 0.02 }))), [
      100,
      "limited by maximum per team at 100 contracts",
    ]);
    const today = pf([held({ costUsd: 50, openedAt: T - 3_600_000 })]);
    assert.deepEqual(bound(sizeOne(opp(), today, settings({ maxPctPerDay: 0.01 }))), [
      100,
      "limited by maximum per day at 100 contracts",
    ]);
    const week = pf([held({ costUsd: 75, openedAt: T - 3 * 86_400_000 })]);
    assert.deepEqual(bound(sizeOne(opp(), week, settings({ maxPctPerWeek: 0.02 }))), [
      250,
      "limited by maximum per week at 250 contracts",
    ]);
    const nfl = pf([held({ costUsd: 400 })]);
    assert.deepEqual(bound(sizeOne(opp(), nfl, settings({ maxPctNflExposure: 0.05 }))), [
      200,
      "limited by maximum NFL exposure at 200 contracts",
    ]);
  });
  void it("capital nearly fully committed: available capital decides", () => {
    assert.deepEqual(bound(sizeOne(opp(), pf([held({ costUsd: 9_950 })]), settings())), [
      100,
      "limited by available capital at 100 contracts",
    ]);
  });
  void it("every cap's value is in the chain, in order, with unpublished venue limits said to be so", () => {
    const caps = sizeOne(opp(), pf(), settings()).chain?.caps ?? [];
    assert.deepEqual(
      caps.map((c) => c.name),
      [
        "conservative capacity",
        "venue maximum order",
        "venue position limit",
        "maximum per position",
        "maximum per game",
        "maximum per team",
        "maximum per day",
        "maximum per week",
        "maximum NFL exposure",
        "available capital",
      ],
    );
    assert.deepEqual(
      caps.filter((c) => c.contracts === null).map((c) => c.note),
      ["not published by the venue", "not published by the venue"],
    );
  });
  void it("a cap under the minimum order gives zero and names the cap", () => {
    const r = sizeOne(opp({ conservativeCapacity: 3 }), pf(), settings());
    assert.deepEqual(
      [r.contracts, r.bindingLimit],
      [0, "limited by conservative capacity at 3 contracts"],
    );
  });
  void it("a contract with a void probability: the stake is lower than without it", () => {
    const r = sizeOne(opp({ at: quoteAt(0, { pVoid: 0.1 }) }), pf(), settings());
    assert.ok(r.contracts > 0 && r.contracts < 600);
  });
});
