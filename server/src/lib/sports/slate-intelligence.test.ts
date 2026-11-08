import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { EventRow } from "./agent-sports-tools.ts";
import {
  assessmentFor,
  buildSlateIntelligence,
  researchPriority,
  slateAnalysisFrom,
  type SlateAnalysis,
} from "./slate-intelligence.ts";

const NOW = Date.parse("2026-11-08T15:00:00Z");

const event = (over: Partial<EventRow>): EventRow => ({
  id: "e",
  leagueId: "l",
  providerEventId: "1",
  homeTeam: "Seahawks",
  awayTeam: "Cardinals",
  homeTeamKey: null,
  awayTeamKey: null,
  homeTeamId: null,
  awayTeamId: null,
  startsAt: new Date(NOW + 3 * 3_600_000),
  status: "scheduled",
  homeScore: null,
  awayScore: null,
  ...over,
});

const analysis = (over: Partial<SlateAnalysis>): SlateAnalysis => ({
  mantuaHomeBps: 4910,
  bookHomeBps: 7820,
  poolHomeBps: null,
  poolAgeSeconds: null,
  marketOpen: false,
  liquidityUsdc: null,
  confidence: "medium",
  evidence: [
    { factor: "injuries", detail: "two starters out", effectBps: -1800 },
    { factor: "venue", detail: "home", effectBps: 250 },
  ],
  riskFactors: ["injury report may be stale"],
  recordsKnown: true,
  quarterbackFlag: false,
  injuryCount: 2,
  ...over,
});

describe("priority and assessment (spec §1.4, §1.5)", () => {
  it("weighs the gap by confidence and data completeness", () => {
    assert.equal(researchPriority(29, "medium", "complete"), "High");
    assert.equal(researchPriority(16, "medium", "complete"), "High");
    assert.equal(
      researchPriority(16, "low", "partial"),
      "Medium",
      "low confidence and partial data demote",
    );
    assert.equal(researchPriority(6, "high", "complete"), "Medium");
    assert.equal(researchPriority(3, "high", "complete"), "Low");
  });
  it("never says bet: twenty points is an audit, high is research, medium is monitor", () => {
    assert.equal(assessmentFor(-29.1, "High"), "Audit forecast");
    assert.equal(assessmentFor(16.3, "High"), "Research further");
    assert.equal(assessmentFor(7, "Medium"), "Monitor");
    assert.equal(assessmentFor(2, "Low"), "Pass");
  });
});

describe("slateAnalysisFrom", () => {
  it("reads the home-side analysis and flips an away-side one", () => {
    const a = slateAnalysisFrom({
      status: "ok",
      side: "away",
      analysis: { probabilityBps: 3000, confidence: "high", evidence: [], riskFactors: [] },
      bookLine: { impliedProbabilityBps: 3500 },
      market: null,
      inputs: {
        team: { record: { wins: 1 }, injuries: [{ position: "QB" }] },
        opponent: { record: null, injuries: [] },
      },
    });
    assert.ok(a);
    assert.equal(a.mantuaHomeBps, 7000);
    assert.equal(a.bookHomeBps, 6500);
    assert.equal(a.quarterbackFlag, true);
    assert.equal(a.recordsKnown, false);
    assert.equal(slateAnalysisFrom({ status: "unavailable" }), null);
  });
});

describe("buildSlateIntelligence", () => {
  const games = [
    { event: event({ providerEventId: "sea" }), analysis: analysis({}) },
    {
      event: event({ providerEventId: "no", homeTeam: "Saints", awayTeam: "Browns" }),
      analysis: analysis({
        mantuaHomeBps: 3790,
        bookHomeBps: 6640,
        evidence: [{ factor: "season record", detail: "2-7 vs 3-6", effectBps: -2200 }],
        injuryCount: 0,
      }),
    },
    {
      event: event({ providerEventId: "was", homeTeam: "Commanders", awayTeam: "Rams" }),
      analysis: analysis({
        mantuaHomeBps: 4990,
        bookHomeBps: 3360,
        evidence: [{ factor: "venue", detail: "home", effectBps: 250 }],
        quarterbackFlag: true,
      }),
    },
    {
      event: event({ providerEventId: "even", homeTeam: "Bears", awayTeam: "Lions" }),
      analysis: analysis({ mantuaHomeBps: 5200, bookHomeBps: 5000, evidence: [] }),
    },
    {
      event: event({
        providerEventId: "live",
        homeTeam: "Falcons",
        awayTeam: "Bengals",
        status: "in_progress",
        startsAt: new Date(NOW - 3_600_000),
        homeScore: 17,
        awayScore: 34,
      }),
      analysis: analysis({ mantuaHomeBps: 500, bookHomeBps: 5500, evidence: [] }),
    },
    {
      event: event({
        providerEventId: "done",
        homeTeam: "Jets",
        awayTeam: "Bills",
        status: "final",
        startsAt: new Date(NOW - 20 * 3_600_000),
        homeScore: 10,
        awayScore: 24,
      }),
      analysis: null,
    },
    { event: event({ providerEventId: "unpriced", homeTeam: "A", awayTeam: "B" }), analysis: null },
  ];
  const s = buildSlateIntelligence(games, { league: "nfl", nowMs: NOW, dataAsOf: null });

  it("counts the slate and keeps live and completed games out of the pregame table", () => {
    assert.deepEqual(s.header.counts, { scheduled: 5, live: 1, completed: 1, postponed: 0 });
    assert.equal(s.header.mantuaMarketsOpen, 0);
    assert.ok(!s.overview.some((r) => r.providerEventId === "live"));
    assert.ok(!s.overview.some((r) => r.providerEventId === "done"));
    assert.equal(s.live[0]?.score, "Bengals 34 – Falcons 17");
    assert.match(s.live[0]?.note ?? "", /not compared with a pregame book line/);
    assert.equal(s.completed[0]?.status, "final");
  });

  it("compares the same team on both sides: the book favourite's probability and Mantua's for that team", () => {
    const sea = s.overview.find((r) => r.providerEventId === "sea");
    assert.ok(sea);
    assert.equal(sea.favorite, "Seahawks");
    assert.equal(sea.referenceBps, 7820);
    assert.equal(sea.mantuaBps, 4910);
    assert.equal(sea.gapPoints, -29.1);
    assert.equal(sea.referenceSource, "book");
    const was = s.overview.find((r) => r.providerEventId === "was");
    assert.ok(was);
    assert.equal(was.favorite, "Rams", "the away side is the book favourite");
    assert.equal(was.referenceBps, 6640);
    assert.equal(was.mantuaBps, 5010);
    assert.equal(was.gapPoints, -16.3);
  });

  it("ranks the top matchups by research importance and labels what the disagreement is about", () => {
    assert.deepEqual(
      s.topMatchups.map((t) => t.providerEventId),
      ["sea", "no", "was"],
    );
    assert.equal(s.topMatchups[0]?.label, "Seahawks injury assumptions");
    assert.equal(s.topMatchups[0]?.assessment, "Audit forecast");
    assert.match(s.topMatchups[0]?.whatToVerify ?? "", /already priced in the absences/);
    assert.equal(s.topMatchups[1]?.label, "Team-strength disagreement");
    assert.equal(s.topMatchups[2]?.label, "Home underdog assessment");
    assert.match(s.topMatchups[2]?.whatToVerify ?? "", /quarterback/);
    assert.match(s.topMatchups[0]?.marketLine ?? "", /reference, not executable/);
    assert.equal(s.topMatchups[0]?.nextAction, "Analyze Cardinals @ Seahawks in depth.");
  });

  it("puts the rest in one line each, including an unpriced game as unavailable", () => {
    const ids = s.otherGames.map((o) => o.providerEventId);
    assert.deepEqual(ids, ["even", "unpriced"]);
    assert.match(s.otherGames[1]?.line ?? "", /no verified price/);
    assert.match(s.otherGames[0]?.line ?? "", /Pass/);
  });

  it("leads with the conclusion and says nothing is executable when no pool is open", () => {
    assert.match(s.bottomLine, /^5 pregame games on the board, 1 live, 1 completed\./);
    assert.match(s.bottomLine, /Seahawks \(78\.2%\)/);
    assert.match(s.bottomLine, /research priorities, not edges/);
    assert.match(s.bottomLine, /nothing is executable today/);
    assert.match(s.takeaway.nextStep, /paper trading is the only workflow/);
    assert.match(s.takeaway.couldChange, /quarterback status/);
    assert.equal(s.followUps[0], "Analyze Cardinals @ Seahawks in depth.");
    assert.equal(s.followUps.length, 3);
  });

  it("an empty slate still answers", () => {
    const e = buildSlateIntelligence([], { league: "nfl", nowMs: NOW, dataAsOf: null });
    assert.equal(e.overview.length, 0);
    assert.match(e.bottomLine, /0 pregame games/);
    assert.match(e.takeaway.focus, /No pregame matchup/);
  });
});
