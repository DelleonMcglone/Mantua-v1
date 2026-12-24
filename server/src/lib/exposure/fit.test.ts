import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rulesForGames } from "../scenarios/payout-rule-fake.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { opp, settings } from "../sizing/size-fake.ts";
import { sizeOne } from "../sizing/size.ts";
import { sizeSlate } from "../sizing/slate.ts";
import { AS_OF, LIMITS } from "./exposure-fake.ts";
import { asFact, exposureTools, type FitInputs } from "./fit.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";

const GAMES = new Map([
  ["g1", { gameId: "g1", home: "nfl:BUF", away: "nfl:MIA", week: "2026 week 12" }],
  ["g2", { gameId: "g2", home: "nfl:PHI", away: "nfl:DAL", week: "2026 week 12" }],
]);
const inputs = (over: Partial<FitInputs> = {}): FitInputs => ({
  model: null,
  games: GAMES,
  pHome: new Map([
    ["g1", 0.5],
    ["g2", 0.5],
  ]),
  rules: rulesForGames(GAMES.values()),
  settings: exposureSettingsAt(readExposureSettings(), AS_OF),
  limits: LIMITS,
  asOf: AS_OF,
  ...over,
});
// 10,000 of capital and 150 already on g1 (BUF): the per-game limit (3%) leaves 150 dollars on g1
const held = paperPortfolio(10_000, [
  {
    contractId: "held",
    gameId: "g1",
    teamKey: "nfl:BUF",
    contracts: 300,
    costUsd: 150,
    openedAt: AS_OF - 3_600_000,
  },
]);

void describe("the exposure check as sizing and trade quality use it (Task 024)", () => {
  void it("a size that fits passes; one that would breach the game limit does not, and the fact says which limit", () => {
    const t = exposureTools(inputs());
    // the fixture prices every size at 0.50: 300 contracts add 150 (exactly the room), 302 add 151
    assert.deepEqual(
      [t.checkAt(opp(), held, 300).ok, t.checkAt(opp(), held, 302).ok],
      [true, false],
    );
    const fact = asFact(t.checkAt(opp(), held, 302));
    assert.deepEqual(
      [fact.breaches, fact.overBudget, fact.correlationModel],
      [["maximum per game (g1): 301 of 300 dollars"], false, "independent"],
    );
  });
  void it("sizing with the check stops at the room the portfolio leaves, and names the binding limit", () => {
    const loose = settings({ maxPctPerGame: 1, maxPctPerTeam: 1 });
    const free = sizeOne(opp(), held, loose);
    const t = exposureTools(inputs());
    const checked = sizeOne(opp(), held, loose, undefined, t.fitFor(opp(), held));
    assert.ok(free.contracts > 300);
    assert.deepEqual(
      [checked.contracts, checked.bindingLimit],
      [300, "limited by correlated exposure"],
    );
  });
  void it("slate sizing runs the check for each opportunity", () => {
    const t = exposureTools(inputs());
    const loose = settings({ maxPctPerGame: 1, maxPctPerTeam: 1 });
    const r = sizeSlate([opp()], held, loose, undefined, t.fitFor);
    assert.equal(r.sized.at(0)?.contracts, 300);
    assert.equal(sizeSlate([opp()], held, loose).sized.at(0)?.contracts === 300, false);
  });
  void it("a size on a contract already held counts what is held: 150 held and 140 more is 290 of 200, refused", () => {
    const t = exposureTools(inputs());
    const o = opp({ contractId: "held" });
    const over = t.checkAt(o, held, 280);
    assert.deepEqual(
      [over.ok, over.reasons],
      [false, ["maximum per position (held): 290 of 200 dollars"]],
    );
    assert.deepEqual(asFact(over).breaches, over.reasons);
    // 50 more dollars fill the limit exactly; one dollar past it does not pass
    assert.deepEqual([t.checkAt(o, held, 100).ok, t.checkAt(o, held, 102).ok], [true, false]);
    // the same order on a contract not held has the whole limit
    assert.equal(t.checkAt(opp(), held, 280).ok, true);
  });
  void it("a recommended size on a held contract is what it was: Task 018's cap already counts what is held", () => {
    const t = exposureTools(inputs());
    const o = opp({ contractId: "held" });
    const s = settings({ maxPctPerPosition: LIMITS.maxPctPerPosition });
    const free = sizeOne(o, held, s);
    assert.deepEqual(
      [free.contracts, free.bindingLimit],
      [100, "limited by maximum per position at 100 contracts"],
    );
    assert.deepEqual(sizeOne(o, held, s, undefined, t.fitFor(o, held)), free);
  });
  void it("the weekly risk budget binds when it is set", () => {
    const budget = { ...inputs().settings, weeklyRiskBudgetPct: 0.02 };
    const t = exposureTools(
      inputs({
        settings: budget,
        limits: { ...LIMITS, maxPctPerGame: 1, maxPctPerPosition: 1, maxPctPerTeam: 1 },
      }),
    );
    // a bad week loses everything held: 150 already, so 50 more dollars (100 contracts) is the most the 200 budget allows
    assert.equal(t.checkAt(opp({ gameId: "g2", teamKey: "nfl:PHI" }), held, 100).ok, true);
    const over = t.checkAt(opp({ gameId: "g2", teamKey: "nfl:PHI" }), held, 102);
    assert.deepEqual([over.ok, asFact(over).overBudget, asFact(over).breaches], [false, true, []]);
  });
});
