import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { matchupBrief, type BriefInput } from "./matchup-brief.ts";

const NOW = Date.parse("2026-11-08T15:00:00Z");

const input = (over: Partial<BriefInput>): BriefInput => ({
  providerEventId: "401",
  team: "Seahawks",
  opponent: "Cardinals",
  side: "home",
  gameStatus: "scheduled",
  startsAt: new Date(NOW + 3 * 3_600_000),
  nowMs: NOW,
  kickoffEastern: "Sun 2026-11-08 13:00 EST",
  probabilityBps: 4910,
  confidence: "medium",
  bookBps: 7820,
  poolBps: null,
  poolAgeSeconds: null,
  poolOpen: false,
  liquidityUsdc: null,
  moveTodayPoints: null,
  evidence: [
    { factor: "injuries", detail: "two starters out", effectBps: -1800 },
    { factor: "venue", detail: "home", effectBps: 250 },
  ],
  riskFactors: ["injury report may be stale"],
  teamFacts: {
    record: { wins: 6, losses: 2, ties: 0 },
    margin: { pointsFor: 200, pointsAgainst: 150, games: 8 },
    injuries: [{ status: "out", player: "Sam Darnold", position: "QB", isStarter: true }],
  },
  opponentFacts: { record: { wins: 2, losses: 6, ties: 0 }, injuries: [] },
  calibration: { modelVersion: "v1", settled: 12, agentBrier: 0.25, referenceBrier: 0.2 },
  ...over,
});

describe("matchupBrief", () => {
  it("marks unverified lines unavailable and compares the same team", () => {
    const b = matchupBrief(input({}));
    assert.match(b.snapshot.moneyline, /^unavailable/);
    assert.match(b.snapshot.spread, /^unavailable/);
    assert.equal(b.snapshot.bookProbability, "78.2% for Seahawks (vig removed, proportional)");
    assert.equal(b.snapshot.mantuaProbability, "49.1% for Seahawks");
    assert.equal(b.snapshot.gapPoints, -29.1);
    assert.equal(b.snapshot.mantuaPool, "not open");
    assert.match(b.snapshot.lineMovement, /^unavailable/);
  });

  it("a twenty-point gap is an audit (one vocabulary with the slate), with the QB and double-count hypotheses and an honest calibration note", () => {
    const b = matchupBrief(input({}));
    assert.equal(b.decision.assessment, "Audit forecast");
    assert.match(b.decision.nextStep, /^Audit the model's inputs/);
    assert.equal(b.decision.paperTrade, null);
    assert.equal(b.decision.realTradeAvailable, false);
    assert.equal(b.keyFactors.quarterbacks.state, "confirmed");
    assert.match(b.keyFactors.quarterbacks.text, /Sam Darnold out \(starter\)/);
    assert.equal(b.keyFactors.teamStrength.state, "interpreted");
    assert.match(b.keyFactors.teamStrength.text, /6-2, \+6\.3 pts\/game vs Cardinals 2-6/);
    assert.ok(b.whyDisagree.hypotheses.some((h) => /double-counts/.test(h)));
    assert.match(b.whyDisagree.calibrationNote, /thin \(12 settled views, 30 needed\)/);
    assert.equal(b.confidence.forecastCalibration, "insufficient evidence");
    assert.equal(b.confidence.marketComparison, "reference only");
    assert.deepEqual(b.confidence.unresolved.slice(0, 2), [
      "Starting quarterback confirmation",
      "Whether the book has priced the listed absences",
    ]);
    assert.ok(b.invalidators.some((x) => /different starting quarterback/.test(x)));
    assert.match(b.story, /disagreement to explain, not a mispricing to assume/);
  });

  it("a material, explainable gap on complete data is a paper trade on the side Mantua favours", () => {
    const b = matchupBrief(
      input({
        probabilityBps: 4990,
        bookBps: 3360,
        team: "Commanders",
        opponent: "Rams",
        evidence: [{ factor: "venue", detail: "home", effectBps: 250 }],
        teamFacts: {
          record: { wins: 3, losses: 5, ties: 0 },
          injuries: [{ status: "questionable", player: "WR", position: "WR" }],
        },
        opponentFacts: { record: { wins: 6, losses: 2, ties: 0 }, injuries: [] },
      }),
    );
    assert.equal(b.decision.assessment, "Paper trade");
    assert.deepEqual(b.decision.paperTrade, {
      providerEventId: "401",
      outcomeIndex: 0,
      team: "Commanders",
    });
    assert.match(b.decision.nextStep, /simulated, no USDC; no Mantua market is open/);
    assert.equal(b.confidence.dataQuality, "complete");
  });

  it("the fade side when Mantua is below the market", () => {
    const b = matchupBrief(
      input({
        probabilityBps: 5500,
        bookBps: 6600,
        evidence: [{ factor: "recent form", detail: "LLWL", effectBps: -600 }],
        teamFacts: {
          record: { wins: 5, losses: 3, ties: 0 },
          injuries: [{ status: "doubtful", player: "LB", position: "LB" }],
        },
      }),
    );
    assert.equal(b.decision.assessment, "Paper trade");
    assert.ok(b.decision.paperTrade);
    assert.equal(b.decision.paperTrade.outcomeIndex, 1, "the opponent's YES");
    assert.equal(b.decision.paperTrade.team, "Cardinals");
  });

  it("a material gap on low confidence or partial data is research, not a paper trade; a modest gap is monitor; agreement is pass; live is monitor; final is pass", () => {
    const lowConf = matchupBrief(input({ probabilityBps: 6800, bookBps: 5800, confidence: "low" }));
    assert.equal(lowConf.decision.assessment, "Research further");
    assert.match(lowConf.decision.reason, /low-confidence estimate/);
    assert.equal(lowConf.decision.paperTrade, null);
    const partial = matchupBrief(
      input({
        probabilityBps: 6800,
        bookBps: 5800,
        opponentFacts: { record: null, injuries: [] },
      }),
    );
    assert.equal(partial.decision.assessment, "Research further");
    assert.match(partial.decision.reason, /partial data/);
    assert.equal(
      matchupBrief(input({ probabilityBps: 6300, bookBps: 5800 })).decision.assessment,
      "Monitor",
    );
    assert.equal(matchupBrief(input({ probabilityBps: 7900 })).decision.assessment, "Pass");
    const live = matchupBrief(
      input({ gameStatus: "in_progress", startsAt: new Date(NOW - 3_600_000) }),
    );
    assert.equal(live.status, "live");
    assert.equal(live.decision.assessment, "Monitor");
    assert.match(live.story, /in progress/);
    const done = matchupBrief(
      input({ gameStatus: "final", startsAt: new Date(NOW - 20 * 3_600_000) }),
    );
    assert.equal(done.decision.assessment, "Pass");
  });

  it("a synchronized pool with calibration evidence reads as such", () => {
    const b = matchupBrief(
      input({
        poolBps: 6000,
        poolAgeSeconds: 120,
        poolOpen: true,
        moveTodayPoints: 2.5,
        probabilityBps: 6200,
        calibration: { modelVersion: "v2", settled: 40, agentBrier: 0.21, referenceBrier: 0.2 },
      }),
    );
    assert.equal(b.confidence.marketComparison, "synchronized");
    assert.equal(b.confidence.forecastCalibration, "available evidence");
    assert.match(b.whyDisagree.calibrationNote, /40 settled views, Brier 0\.210/);
    assert.equal(b.snapshot.lineMovement, "+2.5 pts over 24 h (Mantua pool)");
    assert.equal(b.keyFactors.marketMovement.state, "confirmed");
    assert.equal(b.snapshot.mantuaPool, "open");
    assert.equal(b.decision.assessment, "Pass");
    assert.equal(b.decision.realTradeAvailable, true);
  });
});
