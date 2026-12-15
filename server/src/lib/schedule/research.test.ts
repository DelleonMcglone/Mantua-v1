import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { GameFacts, TeamResult } from "./game-facts.ts";
import {
  buildScheduleResearch,
  formLine,
  shortDate,
  type ScheduleResearchInput,
} from "./research.ts";

/** D-183 — another league's Research: the market's numbers and the stored facts, no model. */

const result = (
  date: string,
  outcome: "W" | "L" | "D",
  home: boolean,
  teamScore: number,
  opponentScore: number,
): TeamResult => ({ date, opponent: "X", home, teamScore, opponentScore, outcome });

const FACTS: GameFacts = {
  league: "epl",
  providerEventId: "740001",
  venue: "Emirates Stadium",
  neutralSite: false,
  home: {
    recent: [
      result("2026-12-06T15:00:00Z", "W", true, 2, 0),
      result("2026-11-29T15:00:00Z", "D", false, 1, 1),
    ],
    record: { wins: 9, losses: 2, draws: 3, since: "2026-08-16T14:00:00Z" },
    standing: {
      place: 1,
      of: 20,
      group: null,
      record: null,
      points: 30,
      season: "2026-27",
      updatedAt: 0,
    },
  },
  away: {
    recent: [result("2026-12-07T14:00:00Z", "L", true, 0, 2)],
    record: null,
  },
  meetings: [
    // Arsenal at home, won 2-1; then away at Bournemouth, drawn 0-0.
    result("2026-04-12T14:00:00Z", "W", true, 2, 1),
    result("2025-10-03T14:00:00Z", "D", false, 0, 0),
  ],
  resultsSince: "2025-10-03T14:00:00Z",
};

const INPUT: ScheduleResearchInput = {
  league: "epl",
  leagueName: "Premier League",
  providerEventId: "740001",
  outcomeIndex: 0,
  threeWay: true,
  status: "scheduled",
  startsAt: Date.UTC(2026, 11, 13, 15),
  home: { name: "Arsenal", abbreviation: "ARS" },
  away: { name: "AFC Bournemouth", abbreviation: "BOU" },
  homeScore: null,
  awayScore: null,
  market: { marketId: "0xaaa", impliedProbabilityBps: 4700, ageSeconds: 30, liquidityUsdc: 10 },
  line: { homeBps: 4650, drawBps: 2850, book: "DraftKings" },
  facts: FACTS,
};

void describe("buildScheduleResearch", () => {
  void it("reads the home side: its price, the book's line, the facts, and says there is no model", () => {
    const r = buildScheduleResearch(INPUT);
    assert.equal(r.kind, "schedule");
    assert.equal(r.side, "home");
    assert.equal(r.team, "Arsenal");
    assert.equal(r.opponent, "AFC Bournemouth");
    assert.deepEqual(r.book, { probabilityBps: 4650, name: "DraftKings" });
    assert.equal(r.market?.impliedProbabilityBps, 4700);
    assert.ok(!("probabilityBps" in r));
    assert.match(r.note, /No Mantua model covers the Premier League/);
    assert.equal(r.facts[0], "Arsenal are at home, at Emirates Stadium.");
    assert.ok(
      r.facts.includes("Arsenal's last 2 stored results, latest first: W D (since 29 Nov 2026)."),
    );
    assert.ok(
      r.facts.some((f) =>
        f.startsWith("Arsenal in stored games this season: 9 won, 3 drawn, 2 lost"),
      ),
    );
    assert.ok(r.facts.includes("Arsenal sit 1st of 20, 30 points (2026-27 table)."));
    assert.ok(
      r.facts.some((f) =>
        f.startsWith(
          "Their last stored meetings: Arsenal 2-1 AFC Bournemouth (12 Apr 2026); AFC Bournemouth 0-0 Arsenal (3 Oct 2025).",
        ),
      ),
    );
    assert.match(r.next, /outcomeIndex 0/);
    assert.match(r.next, /Form no probability of your own/);
  });

  void it("reads the away side first, with the book's away share after home and draw", () => {
    const r = buildScheduleResearch({ ...INPUT, outcomeIndex: 1 });
    assert.equal(r.side, "away");
    assert.equal(r.team, "AFC Bournemouth");
    assert.equal(r.book?.probabilityBps, 10_000 - 4650 - 2850);
    const firstSide = r.facts.findIndex((f) => f.startsWith("AFC Bournemouth's last"));
    const secondSide = r.facts.findIndex((f) => f.startsWith("Arsenal's last"));
    assert.ok(firstSide >= 0 && firstSide < secondSide);
  });

  void it("reads the Draw: both sides, the drawn meetings counted, the book's draw line", () => {
    const r = buildScheduleResearch({ ...INPUT, outcomeIndex: 2 });
    assert.equal(r.side, "draw");
    assert.equal(r.team, "Draw");
    assert.equal(r.opponent, "Arsenal v AFC Bournemouth");
    assert.equal(r.book?.probabilityBps, 2850);
    assert.ok(r.facts.some((f) => f.endsWith("1 of the 2 ended level.")));
  });

  void it("a two-way league's record has no draws column and its book share is the rest", () => {
    const r = buildScheduleResearch({
      ...INPUT,
      league: "nba",
      leagueName: "NBA",
      threeWay: false,
      outcomeIndex: 1,
      line: { homeBps: 6200, drawBps: null, book: null },
      facts: {
        ...FACTS,
        home: {
          ...FACTS.home,
          record: { wins: 12, losses: 5, draws: 0, since: "2026-10-21T23:00:00Z" },
        },
      },
    });
    assert.deepEqual(r.book, { probabilityBps: 3800, name: null });
    assert.ok(
      r.facts.some((f) => f.startsWith("Arsenal in stored games this season: 12 won, 5 lost")),
    );
  });

  void it("with no market it says so, and with no stored facts it lists none", () => {
    const r = buildScheduleResearch({ ...INPUT, market: null, line: null, facts: null });
    assert.equal(r.market, null);
    assert.equal(r.book, null);
    assert.deepEqual(r.facts, []);
    assert.match(r.next, /no market for this side yet/);
  });

  void it("carries the live score while the game is in play", () => {
    const r = buildScheduleResearch({
      ...INPUT,
      status: "in_progress",
      homeScore: 1,
      awayScore: 0,
    });
    assert.deepEqual(r.live, { homeScore: 1, awayScore: 0 });
  });

  void it("carries the weather read, and asks the agent to relay it in a sentence", () => {
    const none = buildScheduleResearch(INPUT);
    assert.equal(none.weather, null);
    assert.doesNotMatch(none.next, /weather/);
    const r = buildScheduleResearch({
      ...INPUT,
      weather: {
        status: "not_available",
        roof: null,
        venue: "Emirates Stadium",
        text: "Played in London, England: Mantua's forecast source covers games in the United States only.",
        forecast: null,
        flags: [],
        material: false,
        source: null,
        note: "Context only.",
      },
    });
    assert.deepEqual(r.weather, {
      status: "not_available",
      text: "Played in London, England: Mantua's forecast source covers games in the United States only.",
      flags: [],
      material: false,
      source: null,
      note: "Context only.",
    });
    assert.match(r.next, /the weather in one short sentence quoting only its figures/);
  });
});

void describe("research text helpers", () => {
  void it("dates in UTC and form lines latest first", () => {
    assert.equal(shortDate("2026-04-12T23:30:00Z"), "12 Apr 2026");
    assert.equal(formLine(FACTS.home.recent), "W D");
  });
});
