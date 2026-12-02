import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { MatchupBrief } from "../sports/matchup-brief.ts";
import {
  candidateFromBrief,
  loopStake,
  loopThesis,
  MAX_LOOP_TRADES_PER_RUN,
  planLoopTrades,
  type LoopCandidate,
} from "./paper-loop-core.ts";

const brief = (over: Partial<MatchupBrief["decision"]>, gap = 13.4): MatchupBrief => ({
  status: "pregame",
  kickoffEastern: "Sun 2026-11-08 16:25 EST",
  dataFreshness: "now",
  snapshot: { gapPoints: gap } as MatchupBrief["snapshot"],
  story: "The book makes the 49ers the favourite at 78.2%.",
  keyFactors: {} as MatchupBrief["keyFactors"],
  whyDisagree: {
    drivers: [
      { factor: "injuries", effectPoints: -9.5, detail: "three receivers out" },
      { factor: "venue", effectPoints: 2.5, detail: "home" },
    ],
    hypotheses: [],
    calibrationNote: "",
  },
  invalidators: [],
  confidence: {} as MatchupBrief["confidence"],
  decision: {
    assessment: "Paper trade",
    reason: "",
    nextStep: "",
    paperTrade: { providerEventId: "401", outcomeIndex: 1, team: "Raiders" },
    paperSides: [],
    realTradeAvailable: false,
    researchPlan: [],
    ...over,
  },
});

const candidate = (over: Partial<LoopCandidate>): LoopCandidate => ({
  providerEventId: "401",
  matchup: "Raiders @ 49ers",
  outcomeIndex: 1,
  team: "Raiders",
  gapPoints: -13.4,
  probabilityBps: 3520,
  confidence: "medium",
  story: "",
  drivers: [],
  kickoffEastern: "Sun 2026-11-08 16:25 EST",
  ...over,
});

const policy = {
  enabled: true,
  maxStakePerTradeUsd: 25,
  dailyBudgetUsd: 100,
  autoLoop: true,
  autoLoopStakeUsd: 10,
};

describe("paper loop — candidates (Task 114 / PT-010)", () => {
  it("only a brief that says Paper trade becomes a candidate, quoting the paper side's probability", () => {
    // Analysed side: home 49ers at 64.8%; the paper side is the away Raiders.
    const c = candidateFromBrief("401", "Raiders @ 49ers", "home", 6480, "medium", brief({}));
    assert.ok(c);
    assert.equal(c.team, "Raiders");
    assert.equal(c.outcomeIndex, 1);
    assert.equal(c.probabilityBps, 3520, "10000 − 6480 for the opponent");
    assert.equal(c.gapPoints, 13.4);
    assert.equal(
      candidateFromBrief("401", "x", "home", 6480, "medium", brief({ assessment: "Monitor" })),
      null,
    );
    assert.equal(
      candidateFromBrief("401", "x", "home", 6480, "medium", brief({ paperTrade: null })),
      null,
    );
  });

  it("the thesis names the side, the rating, the gap and the drivers, and says simulated", () => {
    const c = candidateFromBrief("401", "Raiders @ 49ers", "home", 6480, "medium", brief({}));
    assert.ok(c);
    const t = loopThesis(c);
    assert.match(t, /^Unprompted paper trade on Raiders to win \(Raiders @ 49ers/);
    assert.match(t, /medium confidence/);
    assert.match(t, /13\.4 points above the reference/);
    assert.match(t, /Drivers: injuries \(-9\.5\), venue \(\+2\.5\)/);
    assert.match(t, /Simulated; no USDC\.$/);
  });
});

describe("paper loop — one user's plan", () => {
  it("off → nothing, and says so", () => {
    const plan = planLoopTrades([candidate({})], {
      policy: { ...policy, autoLoop: false },
      openEventIds: new Set(),
      spentTodayUsd: 0,
    });
    assert.equal(plan.trades.length, 0);
    assert.equal(plan.skipped[0]?.reason, "auto loop off");
  });

  it("strongest disagreement first, one per game, skipping games already held", () => {
    const plan = planLoopTrades(
      [
        candidate({ providerEventId: "1", matchup: "A @ B", gapPoints: -6 }),
        candidate({ providerEventId: "2", matchup: "C @ D", gapPoints: 12 }),
        candidate({ providerEventId: "2", matchup: "C @ D", gapPoints: 12, outcomeIndex: 0 }),
        candidate({ providerEventId: "3", matchup: "E @ F", gapPoints: 9 }),
      ],
      { policy, openEventIds: new Set(["3"]), spentTodayUsd: 0 },
    );
    assert.deepEqual(
      plan.trades.map((t) => t.candidate.providerEventId),
      ["2", "1"],
    );
    assert.equal(plan.trades[0]?.stakeUsd, 10);
    assert.match(plan.trades[0]?.thesis ?? "", /Simulated; no USDC/);
    assert.deepEqual(plan.skipped, [
      {
        providerEventId: "3",
        matchup: "E @ F",
        reason: "already holds a paper position in this game",
      },
    ]);
  });

  it("the stake is the opt-in stake capped by the per-trade limit; the daily budget and the per-run cap bound the total", () => {
    assert.equal(loopStake({ ...policy, autoLoopStakeUsd: 40 }), 25);
    assert.equal(loopStake(policy), 10);
    const many = Array.from({ length: 8 }, (_, i) =>
      candidate({ providerEventId: String(i + 1), matchup: `G${String(i + 1)}`, gapPoints: 8 + i }),
    );
    const capped = planLoopTrades(many, { policy, openEventIds: new Set(), spentTodayUsd: 0 });
    assert.equal(capped.trades.length, MAX_LOOP_TRADES_PER_RUN);
    assert.equal(capped.skipped.length, 8 - MAX_LOOP_TRADES_PER_RUN);
    assert.match(capped.skipped[0]?.reason ?? "", /per-run cap/);

    const budget = planLoopTrades(many, { policy, openEventIds: new Set(), spentTodayUsd: 85 });
    assert.equal(budget.trades.length, 1, "$15 left today: one $10 trade");
    assert.match(budget.skipped[0]?.reason ?? "", /Daily paper budget/);
  });

  it("a policy with paper trading switched off refuses every candidate", () => {
    const plan = planLoopTrades([candidate({})], {
      policy: { ...policy, enabled: false },
      openEventIds: new Set(),
      spentTodayUsd: 0,
    });
    assert.equal(plan.trades.length, 0);
    assert.match(plan.skipped[0]?.reason ?? "", /switched off/);
  });
});
