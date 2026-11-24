import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HOME_REGULATION_TIE_LOSES, ruleOn } from "../scenarios/payout-rule-fake.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import type { Opportunity, Quote } from "../sizing/types.ts";
import { AS_OF, LIMITS, position } from "./exposure-fake.ts";
import { exposureTools } from "./fit.ts";
import { portfolioRisk, ruleFor, type RiskContext } from "./risk.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";

const GAMES = new Map([
  ["g1", { gameId: "g1", home: "nfl:BUF", away: "nfl:MIA", week: "2026 week 12" }],
]);
const settings = exposureSettingsAt(readExposureSettings(), AS_OF);
const regulation = ruleOn("g1", "nfl:BUF", "nfl:MIA", "nfl:BUF", HOME_REGULATION_TIE_LOSES);
const ctx = (rules: RiskContext["rules"]): RiskContext => ({
  model: null,
  games: GAMES,
  pHome: new Map([["g1", 0.6]]),
  rules,
  settings,
  capitalUsd: 10_000,
});
// 1,000 BUF contracts at 0.5 on a contract whose regulation tie loses: worth 0.567, not the raw 0.6
const buf = position({ contractId: "buf", contracts: 1000, cost: 500 });

void describe("exposure risk values each position by its contract's payout (Task 029 fix F4-1)", () => {
  void it("get_exposure / get_portfolio_risk: expected P&L 1000 × (0.567 − 0.5) = 67, not the raw 100", () => {
    const r = portfolioRisk([buf], ctx(new Map([["buf", regulation]])));
    assert.ok(Math.abs(r.independent.expectedPnl - 67) < 12, String(r.independent.expectedPnl));
    assert.ok(Math.abs(r.independent.probabilityOfLoss - 0.433) < 0.01);
    assert.deepEqual(r.impliedFromPrice, []);
  });
  void it("no spec in force: valued at its price, and the game is listed", () => {
    const r = portfolioRisk([buf], ctx(new Map()));
    assert.deepEqual(r.impliedFromPrice, ["g1"]);
    assert.ok(Math.abs(r.independent.probabilityOfLoss - 0.5) < 0.01);
  });
  void it("a NO side held as the other outcome token finds its game's rule for its team; never the other side's", () => {
    const rules = new Map([["other-token", regulation]]);
    assert.equal(ruleFor(rules, buf), regulation);
    assert.equal(ruleFor(rules, position({ contractId: "mia", teamKey: "nfl:MIA" })), null);
  });
  void it("check_exposure (sizing and trade quality): both sides of a game lose a regulation tie together, so the bad week is −90", () => {
    const away = ruleOn("g1", "nfl:BUF", "nfl:MIA", "nfl:MIA", HOME_REGULATION_TIE_LOSES);
    const tools = exposureTools({
      model: null,
      games: GAMES,
      pHome: new Map([["g1", 0.6]]),
      rules: new Map([
        ["buf", regulation],
        ["mia", away],
      ]),
      settings,
      limits: LIMITS,
      asOf: AS_OF,
    });
    const held = paperPortfolio(10_000, [
      {
        contractId: "buf",
        gameId: "g1",
        teamKey: "nfl:BUF",
        contracts: 100,
        costUsd: 50,
        openedAt: AS_OF,
      },
    ]);
    const mia: Opportunity = {
      contractId: "mia",
      side: "yes",
      venue: "polymarket",
      gameId: "g1",
      teamKey: "nfl:MIA",
      asOf: AS_OF,
      minOrder: 1,
      maxOrder: null,
      positionLimit: null,
      liquidityLabel: "deep",
      conservativeCapacity: 10_000,
      at: () => ({ price: 0.4 }) as Quote,
      sources: {},
    };
    // either team wins: +50 − 40 or −50 + 60 = +10; a regulation tie (5.5%, past the 5th percentile) loses both: −90.
    // With the raw P(home) one side always paid, and the bad week was +10.
    assert.deepEqual([tools.checkAt(mia, held, 100).badWeek.after], [-90]);
  });
});
