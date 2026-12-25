import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rulesForGames } from "../scenarios/payout-rule-fake.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { CAPITAL as SIZING_CAPITAL, opp, settings } from "../sizing/size-fake.ts";
import { sizeOne } from "../sizing/size.ts";
import { assess } from "../trade-quality/call.ts";
import { facts, rules } from "../trade-quality/facts-fake.ts";
import { checkExposure, type CheckContext } from "./check.ts";
import type { CorrelationModel } from "./correlation-model.ts";
import { AS_OF, CAPITAL, LIMITS, PORTFOLIO, position } from "./exposure-fake.ts";
import { portfolioRisk } from "./risk.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";

const est = (rho: number) => ({
  pairs: 5000,
  raw: rho,
  lambda: 1,
  rho,
  ci: { lo: rho - 0.02, hi: rho + 0.02 },
  small: false,
});
const MODEL: CorrelationModel = {
  version: 7,
  fittedAt: 0,
  data: { source: "test", seasons: [2025], games: 272, from: "a", to: "b" },
  estimates: { same_team: est(0.5), same_week: est(0), other: est(0) },
};
const GAMES = new Map([
  ["g1", { gameId: "g1", home: "nfl:BUF", away: "nfl:MIA", week: "2026 week 12" }],
  ["g2", { gameId: "g2", home: "nfl:PHI", away: "nfl:DAL", week: "2026 week 12" }],
  ["g3", { gameId: "g3", home: "nfl:NYG", away: "nfl:PHI", week: "2026 week 13" }],
  ["g4", { gameId: "g4", home: "nfl:SF", away: "nfl:LAR", week: "2026 week 13" }],
]);
const base = exposureSettingsAt(readExposureSettings(), AS_OF);
const ctx = (over: Partial<CheckContext> = {}): CheckContext => ({
  model: MODEL,
  games: GAMES,
  pHome: new Map([
    ["g1", 0.5],
    ["g2", 0.5],
    ["g3", 0.5],
    ["g4", 0.5],
  ]),
  rules: rulesForGames(GAMES.values()),
  settings: base,
  capitalUsd: 10_000,
  limits: LIMITS,
  asOf: AS_OF,
  ...over,
});
const book = { capital: CAPITAL, positions: PORTFOLIO };
const perPosition = (c: ReturnType<typeof checkExposure>) =>
  c.limits
    .filter((l) => l.limit === "maximum per position")
    .map((l) => [l.scope, l.usedBefore, l.usedAfter]);

void describe("portfolio risk with and without correlation (Task 024)", () => {
  void it("both versions side by side, naming the model; the independent figures match the hand calculation", () => {
    const r = portfolioRisk(PORTFOLIO, ctx());
    // worst case: MIA wins g1 (−149), DAL wins g2 (−150), NYG wins g3 (−90) = −389, one outcome in eight
    assert.deepEqual(
      [
        r.correlationModel,
        r.independent.worstCase,
        r.independent.badWeek,
        r.independent.expectedShortfall,
      ],
      [7, -389, -389, -389],
    );
    // expected P&L at even odds: g1 +1, g2 0, g3 +10
    assert.ok(
      Math.abs(r.independent.expectedPnl - 11) < 4 && Math.abs(r.correlated.expectedPnl - 11) < 4,
    );
    assert.ok(Math.abs(r.independent.probabilityOfLoss - 0.5) < 0.02);
  });
  void it("positions that rest on one team lose together: the correlated version shows more bad weeks, and which games cause them", () => {
    const r = portfolioRisk(PORTFOLIO, ctx());
    // PHI is held in g2 and g3. With same-team correlation 0.5, PHI losing both has probability
    // ¼ + asin(0.5) ÷ 2π = ⅓ instead of ¼; with g1 independent, all three bad is ⅙ instead of ⅛
    const allBad = (x: typeof r.correlated) =>
      x.contributions.reduce((a, c) => a + c.inBadWeeks, 0);
    assert.ok(r.correlated.probabilityOfLoss > r.independent.probabilityOfLoss);
    assert.equal(Math.round(allBad(r.correlated)), -389);
    assert.deepEqual(
      r.correlated.contributions.map((c) => c.gameId),
      ["g2", "g1", "g3"],
    );
    assert.equal(portfolioRisk(PORTFOLIO, ctx({ model: null })).correlationModel, "independent");
    assert.deepEqual(portfolioRisk(PORTFOLIO, ctx()), portfolioRisk(PORTFOLIO, ctx()));
  });
  void it("the weekly risk budget is checked only when the owner has set one; a game with no probability is simulated at its price and listed", () => {
    assert.equal(portfolioRisk(PORTFOLIO, ctx()).weeklyBudget, null);
    const tight = portfolioRisk(
      PORTFOLIO,
      ctx({ settings: { ...base, weeklyRiskBudgetPct: 0.03 } }),
    );
    assert.deepEqual(tight.weeklyBudget, { budgetUsd: 300, badWeekLoss: 389, within: false });
    assert.equal(
      portfolioRisk(PORTFOLIO, ctx({ settings: { ...base, weeklyRiskBudgetPct: 0.05 } }))
        .weeklyBudget?.within,
      true,
    );
    assert.deepEqual(
      portfolioRisk(PORTFOLIO, ctx({ pHome: new Map([["g1", 0.5]]) })).impliedFromPrice,
      ["g2", "g3"],
    );
    assert.deepEqual(
      [portfolioRisk([], ctx()).correlated.badWeek, portfolioRisk([], ctx()).correlated.games],
      [0, 0],
    );
  });
});

void describe("check_exposure (Task 024)", () => {
  void it("a small trade on a new game passes: limits before and after, a wider spread of bets", () => {
    const small = position({
      contractId: "sf",
      gameId: "g4",
      teamKey: "nfl:SF",
      opponentKey: "nfl:LAR",
      week: "2026 week 13",
      contracts: 20,
      cost: 10,
    });
    const c = checkExposure(small, book, ctx());
    assert.deepEqual([c.ok, c.breaches, c.reasons, c.correlationModel], [true, [], [], 7]);
    const nfl = c.limits.find((l) => l.limit === "maximum NFL exposure");
    assert.deepEqual(
      [nfl?.usedBefore, nfl?.usedAfter, nfl?.shareAfter, nfl?.status],
      [489, 499, 0.1996, "ok"],
    );
    assert.ok(c.concentration.after.effectiveBets > c.concentration.before.effectiveBets);
    assert.ok(c.badWeek.change <= 0 && c.badWeek.budget === null);
  });
  void it("a breaching trade is caught on every kind of limit, with what would be used", () => {
    const more = position({
      contractId: "phi-12b",
      gameId: "g2",
      teamKey: "nfl:PHI",
      opponentKey: "nfl:DAL",
      contracts: 400,
      cost: 200,
    });
    const c = checkExposure(more, book, ctx());
    // the game would hold 150 + 200 = 350 of 300; the team 440 of 500 is past the warning level
    assert.deepEqual(
      [c.ok, c.breaches.map((b) => [b.limit, b.scope, b.usedAfter])],
      [false, [["maximum per game", "g2", 350]]],
    );
    assert.deepEqual(c.reasons, ["maximum per game (g2): 350 of 300 dollars"]);
    assert.ok(c.warnings.some((w) => w.limit === "maximum per team" && w.scope === "nfl:PHI"));
    const breached = (over: Partial<typeof LIMITS>, p = more) =>
      checkExposure(
        p,
        book,
        ctx({ limits: { ...LIMITS, maxPctPerGame: 1, ...over } }),
      ).breaches.map((b) => b.limit);
    assert.deepEqual(breached({ maxPctPerPosition: 0.019 }), ["maximum per position"]);
    assert.deepEqual(breached({ maxPctPerTeam: 0.04 }), ["maximum per team"]);
    assert.deepEqual(breached({ maxPctPerDay: 0.05 }), ["maximum per day"]);
    assert.deepEqual(breached({ maxPctPerWeek: 0.05 }), ["maximum per week"]);
    assert.deepEqual(breached({ maxPctNflExposure: 0.06 }), ["maximum NFL exposure"]);
    // a limit already breached by the open positions is shown, and is not blamed on a trade that does not touch it
    assert.equal(
      checkExposure(
        position({ contractId: "sf", gameId: "g4", teamKey: "nfl:SF", contracts: 20, cost: 10 }),
        book,
        ctx(),
      ).limits.find((l) => l.scope === "buf")?.status,
      "breached",
    );
  });
  void it("two accounts holding one contract: a trade that touches neither is not blamed for the larger one's breach", () => {
    // 250 dollars on one contract in one account is over the 200 limit; 5 in the other is not
    const big = position({ contractId: "shared", contracts: 500, cost: 250 });
    const small = position({ ...big, accountId: "paper-2", contracts: 10, cost: 5 });
    const other = position({
      contractId: "sf",
      gameId: "g4",
      teamKey: "nfl:SF",
      opponentKey: "nfl:LAR",
      week: "2026 week 13",
      contracts: 20,
      cost: 10,
    });
    for (const positions of [
      [small, big],
      [big, small],
    ]) {
      const c = checkExposure(other, { capital: CAPITAL, positions }, ctx());
      assert.deepEqual([c.ok, c.reasons, c.warnings], [true, [], []]);
      assert.deepEqual(
        c.limits
          .filter((l) => l.limit === "maximum per position")
          .map((l) => [l.scope, l.usedBefore, l.usedAfter]),
        [
          ["shared", 255, 255],
          ["sf", 0, 10],
        ],
      );
    }
    // a third order on the contract has one row, with what both accounts hold, whichever is read first
    const more = position({ ...big, accountId: "paper-3" });
    const own = [
      [small, big],
      [big, small],
    ].map((positions) => {
      const c = checkExposure(more, { capital: CAPITAL, positions }, ctx());
      return [perPosition(c), c.reasons[0]];
    });
    const expected = [[["shared", 255, 505]], "maximum per position (shared): 505 of 200 dollars"];
    assert.deepEqual(own, [expected, expected]);
  });
  void it("a contract already held: its row is what is held and what is proposed together", () => {
    const held = position({ contractId: "c", contracts: 300, cost: 150 });
    const order = (cost: number) =>
      position({ ...held, contracts: cost * 2, cost, openedAt: AS_OF });
    const at = (cost: number) =>
      checkExposure(order(cost), { capital: CAPITAL, positions: [held] }, ctx());
    assert.deepEqual(
      [at(140).ok, perPosition(at(140)), at(140).reasons],
      [false, [["c", 150, 290]], ["maximum per position (c): 290 of 200 dollars"]],
    );
    // past the warning level, then exactly at the limit
    assert.deepEqual(
      [at(20), at(50)].map((c) => [c.ok, c.warnings.map((w) => [w.limit, w.usedAfter])]),
      [
        [true, [["maximum per position", 170]]],
        [true, [["maximum per position", 200]]],
      ],
    );
    // the other limits count each part once, and the day only what is new
    const day = (c: ReturnType<typeof at>, limit: string) =>
      c.limits.filter((l) => l.limit === limit).map((l) => [l.usedBefore, l.usedAfter]);
    assert.deepEqual(day(at(140), "maximum per game"), [[150, 290]]);
    assert.deepEqual(
      day(at(140), "maximum per day").map(([was, now]) => now - was),
      [140],
    );
    // the same id on another venue is another contract
    const elsewhere = checkExposure(
      { ...order(140), venue: "another" },
      { capital: CAPITAL, positions: [held] },
      ctx(),
    );
    assert.deepEqual(
      [elsewhere.ok, perPosition(elsewhere)],
      [
        true,
        [
          ["c", 150, 150],
          ["c", 0, 140],
        ],
      ],
    );
  });
  void it("the correlated risk budget: a trade that takes the bad week past it does not pass", () => {
    const budget = { ...base, weeklyRiskBudgetPct: 0.045 };
    const loose = { ...LIMITS, maxPctPerGame: 1, maxPctPerPosition: 1, maxPctPerTeam: 1 };
    const more = position({
      contractId: "phi-12b",
      gameId: "g2",
      teamKey: "nfl:PHI",
      opponentKey: "nfl:DAL",
      contracts: 200,
      cost: 100,
    });
    const c = checkExposure(more, book, ctx({ settings: budget, limits: loose }));
    // the bad week goes from −389 to −489 against a budget of 450
    assert.deepEqual(
      [c.badWeek.before, c.badWeek.after, c.badWeek.change, c.badWeek.overBudget, c.ok],
      [-389, -489, -100, true, false],
    );
    assert.match(
      c.reasons.at(0) ?? "",
      /^correlated bad-week loss 489 is over the weekly budget of 450 dollars$/,
    );
  });
});

void describe("sizing and trade quality use the check (Task 024)", () => {
  const pf = paperPortfolio(SIZING_CAPITAL);
  void it("Task 018: a size that fails the check is scaled down to the largest that passes, and says so", () => {
    const free = sizeOne(opp(), pf, settings());
    assert.ok(free.contracts > 100);
    // unchanged when the check passes at the size
    assert.deepEqual(
      sizeOne(opp(), pf, settings(), undefined, () => true),
      free,
    );
    const scaled = sizeOne(opp(), pf, settings(), undefined, (n) => n <= 37);
    assert.deepEqual(
      [scaled.contracts, scaled.bindingLimit, scaled.reason],
      [37, "limited by correlated exposure", null],
    );
    const none = sizeOne(opp(), pf, settings(), undefined, () => false);
    assert.deepEqual([none.contracts, none.bindingLimit], [0, "limited by correlated exposure"]);
  });
  void it("Task 018 with the real check: the size stops where the game limit would be breached", () => {
    const fit = (n: number) =>
      checkExposure(
        position({
          contractId: "phi-12b",
          gameId: "g2",
          teamKey: "nfl:PHI",
          opponentKey: "nfl:DAL",
          contracts: n,
          cost: n * 0.5,
        }),
        book,
        ctx({ limits: { ...LIMITS, maxPctPerPosition: 1 } }),
      ).ok;
    const r = sizeOne(
      opp({ contractId: "phi-12b", gameId: "g2", teamKey: "nfl:PHI" }),
      pf,
      settings(),
      undefined,
      fit,
    );
    // g2 already holds 150 of its 300: 300 more contracts at 0.50 fill it exactly
    assert.deepEqual([r.contracts, r.bindingLimit], [300, "limited by correlated exposure"]);
  });
  void it("Task 020: the portfolio-fit item fails on a breach (the call is Investigate, never Actionable), warns near a limit, and passes otherwise", () => {
    const fit = (over: object) =>
      assess(
        facts({
          exposure: { breaches: [], warnings: [], overBudget: false, correlationModel: 1, ...over },
        }),
        rules(),
      );
    const item = (a: ReturnType<typeof fit>) => a.checklist.find((i) => i.id === "portfolio_fit");
    const bad = fit({ breaches: ["maximum per game (g2): 350 of 300 dollars"] });
    assert.deepEqual(
      [item(bad)?.result, item(bad)?.value, item(bad)?.source, bad.call],
      [
        "fail",
        "would breach: maximum per game (g2): 350 of 300 dollars",
        "Tasks 018 and 024",
        "Investigate",
      ],
    );
    assert.deepEqual(bad.toCheck, [
      "the portfolio fit (would breach: maximum per game (g2): 350 of 300 dollars)",
    ]);
    assert.match(
      item(fit({ overBudget: true }))?.value ?? "",
      /the weekly risk budget on correlated bad-week loss/,
    );
    const near = fit({ warnings: ["maximum per team (nfl:PHI)"] });
    assert.deepEqual([item(near)?.result, near.call], ["warning", "Actionable"]);
    assert.deepEqual([item(fit({}))?.result, fit({}).call], ["pass", "Actionable"]);
    // with no check run, the item is as Task 020 left it
    assert.deepEqual(
      [item(assess(facts(), rules()))?.source, item(assess(facts(), rules()))?.result],
      ["Task 018", "pass"],
    );
  });
});
