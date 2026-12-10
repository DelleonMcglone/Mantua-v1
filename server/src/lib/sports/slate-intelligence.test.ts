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
      snapshot: {
        home: { record: null, injuries: [] },
        away: { record: { wins: 1 }, injuries: [{ position: "QB" }] },
      },
    });
    assert.ok(a);
    assert.equal(a.mantuaHomeBps, 7000);
    assert.equal(a.bookHomeBps, 6500);
    assert.equal(a.quarterbackFlag, true);
    assert.equal(a.recordsKnown, false);
    assert.equal(slateAnalysisFrom({ status: "unavailable" }), null);
  });

  it("Task 116 — carries whether Mantua's number is a model or the market consensus", () => {
    const of = (production: unknown) =>
      slateAnalysisFrom({
        status: "ok",
        side: "home",
        analysis: { probabilityBps: 6000, confidence: "high", evidence: [], riskFactors: [] },
        bookLine: { impliedProbabilityBps: 6000 },
        market: null,
        ...(production === undefined ? {} : { production }),
      });
    assert.equal(of({ source: "market consensus" })?.mantuaSource, "market consensus");
    assert.equal(of({ source: "model" })?.mantuaSource, "model");
    assert.equal(of(undefined)?.mantuaSource, undefined);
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
    assert.match(s.live[0]?.note ?? "", /live vs live/);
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

describe("kickoff window and Polymarket column (Task 111)", async () => {
  const { clockLabel, filterByEasternKickoff, kickoffFilterLabel } =
    await import("./slate-intelligence.ts");
  const { parseGammaEvent } = await import("./polymarket.ts");
  // 1:00 PM, 4:05 PM, 4:25 PM and 8:20 PM EST kickoffs on 2026-11-08.
  const early = event({ providerEventId: "early", startsAt: new Date("2026-11-08T18:00:00Z") });
  const four05 = event({ providerEventId: "405", startsAt: new Date("2026-11-08T21:05:00Z") });
  const four25 = event({ providerEventId: "425", startsAt: new Date("2026-11-08T21:25:00Z") });
  const night = event({ providerEventId: "snf", startsAt: new Date("2026-11-09T01:20:00Z") });

  it("'after 4pm' keeps the 4:05 kickoff and the night game, and drops the early window", () => {
    const kept = filterByEasternKickoff([early, four05, four25, night], 16 * 60, null);
    assert.deepEqual(
      kept.map((e) => e.providerEventId),
      ["405", "425", "snf"],
    );
    assert.deepEqual(
      filterByEasternKickoff([early, four05, four25, night], null, 16 * 60 + 10).map(
        (e) => e.providerEventId,
      ),
      ["early", "405"],
    );
    assert.equal(filterByEasternKickoff([early], null, null).length, 1);
  });

  it("labels the window on the header", () => {
    assert.equal(clockLabel(960), "4:00 PM");
    assert.equal(clockLabel(0), "12:00 AM");
    assert.equal(clockLabel(750), "12:30 PM");
    assert.equal(kickoffFilterLabel(960, null), "Kickoffs at or after 4:00 PM ET");
    assert.equal(kickoffFilterLabel(null, 780), "Kickoffs before 1:00 PM ET");
    assert.equal(kickoffFilterLabel(960, 1200), "Kickoffs between 4:00 PM and 8:00 PM ET");
    assert.equal(kickoffFilterLabel(null, null), null);
  });

  it("adds Polymarket's price for the SAME team and the gap against Mantua; a live Polymarket game shows no gap", () => {
    const poly = parseGammaEvent({
      slug: "nfl-ari-sea-2026-11-08",
      title: "Cardinals vs. Seahawks",
      live: false,
      markets: [
        {
          sportsMarketType: "moneyline",
          outcomes: '["Cardinals", "Seahawks"]',
          outcomePrices: '["0.085", "0.915"]',
          liquidityNum: 120000,
          gameStartTime: "2026-11-08 21:25:00+00",
          updatedAt: "2026-11-08T20:00:00Z",
        },
      ],
    });
    assert.ok(poly);
    const games = [
      {
        event: event({ startsAt: new Date("2026-11-08T21:25:00Z") }),
        analysis: analysis({}),
        polymarket: poly,
      },
      {
        event: event({ providerEventId: "2", homeTeam: "Bears", awayTeam: "Buccaneers" }),
        analysis: analysis({ mantuaHomeBps: 6490, bookHomeBps: 7000 }),
        polymarket: null,
      },
    ];
    const s = buildSlateIntelligence(games, {
      league: "nfl",
      nowMs: NOW,
      dataAsOf: null,
      kickoffAfter: 960,
      polymarket: { requested: true, note: null },
    });
    assert.equal(s.header.kickoffFilter, "Kickoffs at or after 4:00 PM ET");
    assert.equal(s.header.polymarketMatched, 1);
    const sea = s.overview.find((r) => r.providerEventId === "1");
    assert.ok(sea?.polymarket);
    // The favourite is Seattle on the book (78.2%); Polymarket's Seattle price is 91.5%.
    assert.equal(sea.polymarket.bps, 9150);
    assert.equal(sea.polymarket.gapPoints, -42.4, "Mantua 49.1 − Polymarket 91.5");
    assert.equal(sea.polymarket.live, false);
    const chi = s.overview.find((r) => r.providerEventId === "2");
    assert.equal(chi?.polymarket, null);
    assert.match(s.bottomLine, /Polymarket prices matched for 1 of 2 games/);
    assert.ok(
      s.topMatchups[0]?.polymarketLine?.startsWith(
        "Polymarket: Seahawks 91.5% (mid, $120k liquidity); Mantua −42.4 vs Polymarket.",
      ),
    );
    assert.ok(s.notes.some((n) => /Polymarket prices are the mid/.test(n)));

    const live = buildSlateIntelligence([{ ...games[0], polymarket: { ...poly, live: true } }], {
      league: "nfl",
      nowMs: NOW,
      dataAsOf: null,
      polymarket: { requested: true, note: null },
    });
    const row = live.overview[0];
    assert.ok(row.polymarket);
    assert.equal(row.polymarket.gapPoints, null);
    assert.match(row.polymarket.note ?? "", /not synchronized/);
    assert.match(live.bottomLine, /1 in play there: shown, not synchronized/);

    // Task 113 — like with like: once Mantua's feed is live too, the live row
    // compares Mantua's in-play estimate with the venue's in-play price.
    const inPlay = buildSlateIntelligence(
      [
        {
          event: event({ status: "in_progress", startsAt: new Date(NOW - 3_600_000) }),
          analysis: analysis({}),
          polymarket: { ...poly, live: true },
        },
      ],
      { league: "nfl", nowMs: NOW, dataAsOf: null, polymarket: { requested: true, note: null } },
    );
    assert.equal(inPlay.overview.length, 0, "live games stay out of the pregame table");
    const liveRow = inPlay.live[0];
    assert.ok(liveRow.polymarket);
    assert.equal(liveRow.mantuaHomeBps, 4910);
    assert.equal(liveRow.polymarket.bps, 9150);
    assert.equal(liveRow.polymarket.gapPoints, -42.4, "Mantua live 49.1 − Polymarket live 91.5");
    assert.match(liveRow.polymarket.note ?? "", /^Live vs live/);
    assert.match(inPlay.bottomLine, /1 compared live against Mantua's in-play estimate/);
  });

  it("without the flag the rows carry no Polymarket field and the header says null", () => {
    const s = buildSlateIntelligence([{ event: event({}), analysis: analysis({}) }], {
      league: "nfl",
      nowMs: NOW,
      dataAsOf: null,
    });
    assert.equal(s.header.polymarketMatched, null);
    assert.equal(s.header.kickoffFilter, null);
    assert.equal("polymarket" in (s.overview[0] ?? {}), false);
    assert.equal(s.topMatchups[0]?.polymarketLine, null);
  });

  it("a failed Polymarket read is said, not guessed", () => {
    const s = buildSlateIntelligence(
      [{ event: event({}), analysis: analysis({}), polymarket: null }],
      {
        league: "nfl",
        nowMs: NOW,
        dataAsOf: null,
        polymarket: { requested: true, note: "Polymarket Gamma API responded 503" },
      },
    );
    assert.equal(s.header.polymarketMatched, 0);
    assert.match(
      s.bottomLine,
      /Polymarket prices were unavailable: Polymarket Gamma API responded 503/,
    );
  });
});
