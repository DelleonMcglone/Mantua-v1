import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gateByRuleSnapshots } from "./gate.ts";
import { RULE_SETS, ruleHash, type RuleSnapshot } from "./rulebook.ts";
import type { ResolutionPlan } from "../sports/resolution.ts";

const A = `0x${"a".repeat(64)}` as const;
const B = `0x${"b".repeat(64)}` as const;
const C = `0x${"c".repeat(64)}` as const;

const plan: ResolutionPlan = {
  freezes: [A, B, C],
  submissions: [
    { marketId: A, providerEventId: "g1", kind: "resolve", outcome: 0, marketOutcomeIndex: 0 },
    { marketId: B, providerEventId: "g1", kind: "resolve", outcome: 1, marketOutcomeIndex: 1 },
    { marketId: C, providerEventId: "g2", kind: "void" },
  ],
  held: [],
  assessments: [],
};

const rs = RULE_SETS["nfl-moneyline"];
const good = (marketId: string): RuleSnapshot => ({
  marketId,
  ruleSetId: rs.id,
  ruleVersion: rs.version,
  ruleHash: ruleHash(rs),
});

void describe("gateByRuleSnapshots (Track A3)", () => {
  void it("passes markets whose terms are unchanged, counts legacy ones", () => {
    const r = gateByRuleSnapshots(
      plan,
      new Map([
        [A, good(A)],
        [B, good(B)],
      ]),
    );
    assert.equal(r.plan.submissions.length, 3);
    assert.equal(r.held.length, 0);
    assert.equal(r.legacy, 1);
  });

  void it("holds every market of a game when one market's terms changed", () => {
    const stale = { ...good(B), ruleHash: "0".repeat(64) };
    const r = gateByRuleSnapshots(
      plan,
      new Map([
        [A, good(A)],
        [B, stale],
        [C, good(C)],
      ]),
    );
    assert.deepEqual(
      r.plan.submissions.map((s) => s.marketId),
      [C],
    );
    assert.deepEqual(
      r.plan.held.map((h) => h.providerEventId),
      ["g1"],
    );
    assert.deepEqual(
      r.held.map((h) => h.marketId),
      [B],
    );
    assert.deepEqual(r.plan.freezes, [A, B, C], "freezes untouched");
  });
});
