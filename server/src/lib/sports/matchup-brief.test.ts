import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { headToHeadHistory, lineHistory, quarterbackRead } from "./known-facts.ts";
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
    differential: { total: 50, perGame: 6.3, games: 8 },
    injuries: [{ status: "out", player: "Sam Darnold", position: "QB", isStarter: true }],
  },
  opponentFacts: { record: { wins: 2, losses: 6, ties: 0 }, injuries: [] },
  calibration: { modelVersion: "v1", settled: 12, agentBrier: 0.25, referenceBrier: 0.2 },
  ...over,
});

describe("matchupBrief", () => {
  it("states the quarterbacks, the history and the line when they were read, and stops calling them unknown", () => {
    const without = matchupBrief(input({}));
    assert.equal(without.keyFactors.headToHead.state, "unverified");
    assert.equal(without.keyFactors.marketReaction.state, "unverified");
    assert.ok(without.confidence.unresolved.includes("Line movement since open"));
    assert.ok(without.confidence.unresolved.includes("Starting quarterback confirmation"));

    const injuries = [
      {
        status: "out",
        player: "Riq Woolen",
        position: "CB",
        isStarter: null,
        reportedAt: "2026-11-06T15:00:00Z",
      },
    ];
    const b = matchupBrief(
      input({
        teamFacts: { record: { wins: 6, losses: 2, ties: 0 }, injuries },
        quarterbackReads: {
          team: quarterbackRead("Seahawks", ["Sam Darnold", "Drew Lock"], [], injuries),
          opponent: quarterbackRead("Cardinals", ["Kyler Murray", "Jacoby Brissett"], [], []),
        },
        history: headToHeadHistory(
          { code: "SEA", name: "Seahawks" },
          { code: "ARI", name: "Cardinals" },
          [],
        ),
        lineHistory: lineHistory(
          [
            {
              observedAt: new Date("2026-11-03T15:00:00Z"),
              homeImpliedBps: 7500,
              sportsbook: "DraftKings",
              rawHomeOdds: "-360",
              rawAwayOdds: "285",
              spread: "-7.5",
            },
            {
              observedAt: new Date("2026-11-08T14:00:00Z"),
              homeImpliedBps: 7820,
              sportsbook: "DraftKings",
              rawHomeOdds: "-360",
              rawAwayOdds: "285",
              spread: "-7.5",
            },
          ],
          "home",
          { home: "Seahawks", away: "Cardinals" },
          [{ team: "Seahawks", home: true, injuries }],
          NOW,
        ),
      }),
    );
    assert.equal(b.keyFactors.quarterbacks.state, "confirmed");
    assert.match(
      b.keyFactors.quarterbacks.text,
      /Seahawks: Sam Darnold starts .* Backup: Drew Lock\./,
    );
    assert.match(b.keyFactors.quarterbacks.text, /Cardinals: Kyler Murray starts/);
    assert.equal(b.keyFactors.headToHead.state, "confirmed");
    assert.match(
      b.keyFactors.headToHead.text,
      /^Since 1999, playoffs included: Seahawks \d+, Cardinals \d+/,
    );
    assert.equal(b.keyFactors.marketMovement.state, "confirmed");
    assert.match(
      b.snapshot.lineMovement,
      /Seahawks 75\.0% when first recorded Nov 3, 78\.2% now, \+3\.2 pts/,
    );
    assert.equal(b.snapshot.moneyline, "Seahawks -360, Cardinals +285 (DraftKings)");
    assert.equal(b.snapshot.spread, "Seahawks -7.5 (DraftKings)");
    assert.match(
      b.keyFactors.marketReaction.text,
      /Riq Woolen \(CB, Seahawks\) was listed out on Nov 6: the line has moved \+3\.2 pts for the Seahawks since \(toward the Seahawks\)\./,
    );
    assert.deepEqual(b.confidence.unresolved, []);
  });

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
    assert.match(
      b.keyFactors.teamStrength.text,
      /6-2, \+50 points \(\+6\.3 per game over 8 games\) vs Cardinals 2-6/,
    );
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
    assert.equal(
      b.decision.nextStep,
      "Paper trade either side (simulated, no USDC). The gap points to Commanders: Mantua 49.9% against the reference's 33.6%. Rams is still the favourite to win. No Mantua market is open for a real trade.",
    );
    assert.deepEqual(
      b.decision.paperSides.map((x) => [x.team, x.outcomeIndex, x.mantuaBps, x.referenceBps]),
      [
        ["Commanders", 0, 4990, 3360],
        ["Rams", 1, 5010, 6640],
      ],
    );
    assert.equal(b.confidence.dataQuality, "complete");
  });

  it("on the market consensus there is no model gap: pass, no paper suggestion, either side still open", () => {
    const b = matchupBrief(
      input({ probabilityBps: 7820, bookBps: 7820, evidence: [], consensus: true }),
    );
    assert.equal(b.snapshot.gapPoints, null);
    assert.equal(b.snapshot.mantuaProbability, "78.2% for Seahawks (the market consensus)");
    assert.match(b.story, /Mantua shows the market consensus, 78\.2% for Seahawks\./);
    assert.equal(b.decision.assessment, "Pass");
    assert.equal(
      b.decision.reason,
      "Mantua shows the market consensus, so there is no model gap to test.",
    );
    assert.match(
      b.decision.nextStep,
      /^No model gap to act on\. You can still paper trade either side/,
    );
    assert.equal(b.decision.paperTrade, null);
    assert.deepEqual(
      b.decision.paperSides.map((x) => x.team),
      ["Seahawks", "Cardinals"],
    );
    assert.equal(b.confidence.forecastCalibration, "not applicable (market consensus)");
    assert.match(b.whyDisagree.calibrationNote, /no forecast calibration to report/);
    assert.ok(!b.invalidators.some((x) => /Known model bias/.test(x)));
    // A pool that differs from the book is not Mantua's gap either.
    const withPool = matchupBrief(
      input({
        probabilityBps: 7820,
        bookBps: 7820,
        poolBps: 6000,
        poolAgeSeconds: 60,
        poolOpen: true,
        evidence: [],
        consensus: true,
      }),
    );
    assert.equal(withPool.snapshot.gapPoints, null);
    assert.equal(withPool.decision.assessment, "Pass");
    assert.equal(withPool.decision.paperTrade, null);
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
    // Either side can be paper traded; the gap side is listed first.
    assert.deepEqual(
      b.decision.paperSides.map((x) => x.team),
      ["Cardinals", "Seahawks"],
    );
    assert.match(
      b.decision.nextStep,
      /^Paper trade either side \(simulated, no USDC\)\. The gap points to Cardinals: Mantua 45\.0% against the reference's 34\.0%\./,
    );
    assert.match(b.decision.nextStep, /is still the favourite to win\./);
  });

  it("a material gap on low confidence or partial data is research, not a paper trade; a modest gap is monitor; agreement is pass; live is monitor; final is pass", () => {
    const lowConf = matchupBrief(input({ probabilityBps: 6800, bookBps: 5800, confidence: "low" }));
    assert.equal(lowConf.decision.assessment, "Research further");
    assert.match(lowConf.decision.reason, /low-confidence estimate/);
    assert.equal(lowConf.decision.paperTrade, null);
    assert.equal(lowConf.decision.paperSides.length, 2, "either side stays open to the user");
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
    assert.equal(
      b.snapshot.lineMovement,
      "+2.5 pts for Seahawks over 24 h, toward Seahawks (Mantua pool)",
    );
    assert.equal(b.keyFactors.marketMovement.state, "confirmed");
    assert.equal(b.snapshot.mantuaPool, "open");
    assert.equal(b.decision.assessment, "Pass");
    assert.equal(b.decision.realTradeAvailable, true);
  });
});

describe("prediction markets in the snapshot and the research plan (Task 112)", async () => {
  const { matchupBrief: brief } = await import("./matchup-brief.ts");
  const { parseGammaEvent } = await import("./polymarket.ts");
  const { GAMMA_EVENT } = await import("./polymarket.test.ts");
  const { buildKalshiGames } = await import("./kalshi.ts");
  const { KALSHI_MARKETS } = await import("./kalshi.test.ts");

  it("moneyline, spread and total come from the venues, named, for the same team", () => {
    const poly = parseGammaEvent({ ...GAMMA_EVENT, live: false });
    const kalshi = buildKalshiGames(KALSHI_MARKETS)[0];
    assert.ok(poly && kalshi);
    const b = brief(
      input({
        team: "Chargers",
        opponent: "Texans",
        venues: { polymarket: poly, kalshi, notes: {} },
      }),
    );
    assert.equal(
      b.snapshot.moneyline,
      "Polymarket: Chargers 6.5% (pregame, Mantua +42.6) · Kalshi: Chargers 71.5% (pregame, Mantua −22.4) — prediction-market prices for the same team, not a sportsbook moneyline",
    );
    assert.deepEqual(b.snapshot.venueGaps, { polymarket: 42.6, kalshi: -22.4 });
    assert.equal(b.snapshot.venueComparison, "pregame");
    assert.equal(
      b.snapshot.spread,
      "Polymarket: Texans −7.5 (52.0% to cover) · Kalshi: CHI −3.5 (58.5% to cover)",
    );
    assert.equal(
      b.snapshot.total,
      "Polymarket: O/U 44.5 (over 50.5%) · Kalshi: O/U 47.5 (over 49.0%)",
    );
  });

  it("like with like (Task 113): a live venue price compares with the live estimate, never across states", () => {
    const poly = parseGammaEvent(GAMMA_EVENT); // live: true
    assert.ok(poly);
    const live = brief(
      input({
        team: "Chargers",
        opponent: "Texans",
        gameStatus: "in_progress",
        startsAt: new Date(NOW - 3_600_000),
        venues: { polymarket: poly, kalshi: null, notes: {} },
      }),
    );
    assert.equal(live.snapshot.venueComparison, "live vs live");
    assert.deepEqual(live.snapshot.venueGaps, { polymarket: 42.6, kalshi: null });
    assert.match(live.snapshot.moneyline, /in play, vs Mantua's live estimate, Mantua \+42\.6/);
    assert.equal(live.confidence.marketComparison, "synchronized");

    const crossed = brief(
      input({
        team: "Chargers",
        opponent: "Texans",
        venues: { polymarket: poly, kalshi: null, notes: {} },
      }),
    );
    assert.equal(crossed.snapshot.venueComparison, "not synchronized");
    assert.deepEqual(crossed.snapshot.venueGaps, { polymarket: null, kalshi: null });
    assert.match(crossed.snapshot.moneyline, /not synchronized/);
    assert.equal(crossed.confidence.marketComparison, "reference only");
  });

  it("without a venue match the lines say unavailable and name both venues", () => {
    const b = brief(input({ venues: { polymarket: null, kalshi: null, notes: {} } }));
    assert.match(b.snapshot.moneyline, /^unavailable — .*Polymarket or Kalshi$/);
    assert.match(b.snapshot.spread, /^unavailable/);
  });

  it("Research further and Audit forecast carry a plan with free reads and paid fallbacks", () => {
    const b = brief(input({}));
    assert.equal(b.decision.assessment, "Audit forecast");
    const plan = b.decision.researchPlan;
    assert.ok(plan.length >= 2);
    assert.equal(plan[0]?.question, "Who starts at quarterback?");
    assert.ok(plan.every((s) => s.free.length > 0));
    assert.ok(plan.some((s) => s.paid.length > 0));
    const agree = brief(input({ probabilityBps: 7900 }));
    assert.equal(agree.decision.assessment, "Pass");
    assert.ok(
      agree.decision.researchPlan.length >= 1,
      "a plan exists even when nothing is flagged",
    );
  });

  void it("the weather read is a key factor: confirmed when read, unverified when not", () => {
    const read = matchupBrief(
      input({ weather: { text: "Outdoors. Snow, 28°F at kickoff.", status: "forecast" } }),
    );
    assert.deepEqual(read.keyFactors.weather, {
      text: "Outdoors. Snow, 28°F at kickoff.",
      state: "confirmed",
    });
    const none = matchupBrief(
      input({ weather: { text: "The weather service did not answer.", status: "not_available" } }),
    );
    assert.equal(none.keyFactors.weather.state, "unverified");
    assert.deepEqual(matchupBrief(input({})).keyFactors.weather, {
      text: "Weather was not read for this view.",
      state: "unverified",
    });
  });

  void it("Task 115 — the season paragraph is a key factor only when it was asked for", () => {
    const read = matchupBrief(input({ season: { text: "Chiefs: 10-3 this season." } }));
    assert.deepEqual(read.keyFactors.season, {
      text: "Chiefs: 10-3 this season.",
      state: "confirmed",
    });
    const failed = matchupBrief(input({ season: { text: null } }));
    assert.equal(failed.keyFactors.season?.state, "unverified");
    assert.equal(matchupBrief(input({})).keyFactors.season, undefined);
  });
});
