import assert from "node:assert/strict";
import { test } from "node:test";

import { SPORT_MARKET_RULES, sportMarketRules } from "./market-rules.ts";
import { LEAGUE_REGISTRY } from "./registry.ts";

void test("every listed sport has its market rules written down, once", () => {
  const sports = new Set(LEAGUE_REGISTRY.map((l) => l.sportId));
  for (const sport of sports) assert.ok(sportMarketRules(sport), sport);
  assert.equal(new Set(SPORT_MARKET_RULES.map((r) => r.sport)).size, SPORT_MARKET_RULES.length);
});

void test("no rule set is approved, and only the NFL has markets", () => {
  // Approving a sport's rules is the owner's decision. Record it in
  // docs/decisions before changing this test.
  for (const rules of SPORT_MARKET_RULES) assert.equal(rules.approved, false, rules.sport);
  assert.deepEqual(
    LEAGUE_REGISTRY.filter((l) => l.marketsEnabled).map((l) => l.leagueId),
    ["nfl"],
  );
});

void test("a sport that can end level says how a market would treat the draw", () => {
  const soccer = sportMarketRules("soccer");
  assert.equal(soccer?.drawPossible, true);
  assert.equal(soccer.proposed.outcomes, "three_way");
  assert.ok(soccer.blockers.some((b) => b.includes("two-outcome")));
  for (const rules of SPORT_MARKET_RULES) {
    assert.ok(rules.blockers.length > 0, rules.sport);
    assert.ok(rules.proposed.postponed.length > 0 && rules.proposed.cancelled.length > 0);
  }
});
