import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildGameFacts,
  buildRecord,
  RECENT_RESULTS,
  resultFor,
  type FactsGame,
  type RecordGame,
} from "./game-facts.ts";

const at = (iso: string): number => Date.parse(iso);

function game(over: Partial<FactsGame>): FactsGame {
  return {
    providerEventId: "g",
    startsAt: at("2026-12-20T00:00Z"),
    status: "final",
    homeTeamKey: "nba:BOS",
    awayTeamKey: "nba:NY",
    homeTeam: "Boston Celtics",
    awayTeam: "New York Knicks",
    homeAbbreviation: "BOS",
    awayAbbreviation: "NY",
    homeScore: null,
    awayScore: null,
    venueName: "TD Garden",
    neutralSite: false,
    ...over,
  };
}

const UPCOMING = game({ providerEventId: "next", status: "scheduled" });

void test("each side's recent results are its own, most recent first, from its point of view", () => {
  const finals = [
    game({
      providerEventId: "a",
      startsAt: at("2026-12-10T00:00Z"),
      homeScore: 110,
      awayScore: 99,
    }),
    game({
      providerEventId: "b",
      startsAt: at("2026-12-12T00:00Z"),
      homeTeamKey: "nba:MIA",
      homeTeam: "Miami Heat",
      homeAbbreviation: "MIA",
      awayTeamKey: "nba:BOS",
      awayTeam: "Boston Celtics",
      awayAbbreviation: "BOS",
      homeScore: 101,
      awayScore: 95,
    }),
  ];
  const facts = buildGameFacts("nba", UPCOMING, finals);
  assert.deepEqual(
    facts.home.recent.map(
      (r) =>
        `${r.outcome} ${String(r.teamScore)}-${String(r.opponentScore)} ${r.home ? "vs" : "at"} ${r.opponent}`,
    ),
    ["L 95-101 at MIA", "W 110-99 vs NY"],
  );
  assert.deepEqual(
    facts.away.recent.map((r) => `${r.outcome} ${r.opponent}`),
    ["L BOS"],
  );
  // The one stored meeting, from the home side's point of view.
  assert.equal(facts.meetings.length, 1);
  assert.equal(facts.meetings[0].outcome, "W");
  assert.equal(facts.venue, "TD Garden");
  assert.equal(facts.resultsSince, "2026-12-10T00:00:00.000Z");
});

void test("a level game is a draw, and a meeting with sides swapped still counts", () => {
  const facts = buildGameFacts(
    "epl",
    game({
      providerEventId: "next",
      status: "scheduled",
      homeTeamKey: "epl:359",
      awayTeamKey: "epl:349",
    }),
    [
      game({
        providerEventId: "a",
        startsAt: at("2026-12-05T15:00Z"),
        homeTeamKey: "epl:349",
        awayTeamKey: "epl:359",
        homeAbbreviation: "BOU",
        awayAbbreviation: "ARS",
        homeScore: 1,
        awayScore: 1,
      }),
    ],
  );
  assert.equal(facts.home.recent[0].outcome, "D");
  assert.equal(facts.home.recent[0].home, false);
  assert.equal(facts.home.recent[0].opponent, "BOU");
  assert.equal(facts.meetings.length, 1);
});

void test("nothing from the game itself, from later games, or from unfinished ones", () => {
  const finals = [
    game({ providerEventId: "next", homeScore: 1, awayScore: 0 }),
    game({
      providerEventId: "later",
      startsAt: at("2026-12-25T00:00Z"),
      homeScore: 100,
      awayScore: 90,
    }),
    game({
      providerEventId: "live",
      startsAt: at("2026-12-18T00:00Z"),
      status: "in_progress",
      homeScore: 50,
      awayScore: 40,
    }),
    game({ providerEventId: "noscore", startsAt: at("2026-12-17T00:00Z") }),
  ];
  const facts = buildGameFacts("nba", UPCOMING, finals);
  assert.deepEqual(facts.home.recent, []);
  assert.deepEqual(facts.away.recent, []);
  assert.deepEqual(facts.meetings, []);
});

void test("at most five results a side, and no probability anywhere", () => {
  const finals = Array.from({ length: 9 }, (_, i) =>
    game({
      providerEventId: `f${String(i)}`,
      startsAt: at("2026-12-01T00:00Z") + i * 86_400_000,
      homeScore: 100 + i,
      awayScore: 90,
    }),
  );
  const facts = buildGameFacts("nba", UPCOMING, finals);
  assert.equal(facts.home.recent.length, RECENT_RESULTS);
  assert.equal(facts.home.recent[0].teamScore, 108);
  assert.doesNotMatch(JSON.stringify(facts), /probab|odds|bps|forecast|edge/i);
  // With no stored result there is no "since" date to show.
  assert.equal(buildGameFacts("nba", UPCOMING, []).resultsSince, null);
});

void test("a team with no key gets no results instead of someone else's", () => {
  const facts = buildGameFacts(
    "ncaam",
    game({ providerEventId: "next", status: "scheduled", homeTeamKey: null }),
    [
      game({
        providerEventId: "a",
        startsAt: at("2026-12-10T00:00Z"),
        homeTeamKey: null,
        homeScore: 70,
        awayScore: 60,
      }),
    ],
  );
  assert.deepEqual(facts.home.recent, []);
  assert.equal(facts.away.recent.length, 1);
  assert.deepEqual(facts.meetings, []);
});

const rec = (
  startsAt: string,
  homeScore: number | null,
  awayScore: number | null,
  over: Partial<RecordGame> = {},
): RecordGame => ({
  startsAt: at(startsAt),
  homeTeamKey: "nba:BOS",
  awayTeamKey: "nba:NY",
  homeScore,
  awayScore,
  seasonType: "regular",
  ...over,
});

void test("a side's record counts its stored season results and says from when", () => {
  const finals = [
    rec("2026-10-22T00:00Z", 100, 90),
    rec("2026-11-02T00:00Z", 95, 101),
    rec("2026-11-09T00:00Z", 88, 80, { homeTeamKey: "nba:NY", awayTeamKey: "nba:BOS" }),
    rec("2026-11-10T00:00Z", 120, 100, { homeTeamKey: "nba:MIA", awayTeamKey: "nba:DEN" }),
  ];
  const from = at("2026-09-30T00:00Z");
  const before = at("2026-12-20T00:00Z");
  assert.deepEqual(buildRecord("nba:BOS", finals, from, before), {
    wins: 1,
    losses: 2,
    draws: 0,
    since: "2026-10-22T00:00:00.000Z",
  });
  assert.deepEqual(buildRecord("nba:NY", finals, from, before), {
    wins: 2,
    losses: 1,
    draws: 0,
    since: "2026-10-22T00:00:00.000Z",
  });
  assert.equal(buildRecord("nba:LAL", finals, from, before), null);
  assert.equal(buildRecord(null, finals, from, before), null);
});

void test("the record leaves out exhibitions, playoffs, last season and later games", () => {
  const from = at("2026-09-30T00:00Z");
  const before = at("2026-12-20T00:00Z");
  const finals = [
    rec("2026-10-05T00:00Z", 100, 90, { seasonType: "preseason" }),
    rec("2026-05-05T00:00Z", 100, 90, { seasonType: "postseason" }),
    rec("2026-03-01T00:00Z", 100, 90),
    rec("2026-12-21T00:00Z", 100, 90),
    rec("2026-11-01T00:00Z", null, null),
    rec("2026-11-02T00:00Z", 1, 1, { seasonType: null }),
  ];
  // Only the unlabeled draw is counted: soccer's feed does not label games.
  assert.deepEqual(buildRecord("nba:BOS", finals, from, before), {
    wins: 0,
    losses: 0,
    draws: 1,
    since: "2026-11-02T00:00:00.000Z",
  });
});

void test("the facts carry each side's record, and none without season games", () => {
  const withSeason = buildGameFacts("nba", UPCOMING, [], {
    finals: [rec("2026-10-22T00:00Z", 100, 90)],
    startsAt: at("2026-09-30T00:00Z"),
  });
  assert.equal(withSeason.home.record?.wins, 1);
  assert.equal(withSeason.away.record?.losses, 1);
  const without = buildGameFacts("nba", UPCOMING, []);
  assert.equal(without.home.record, null);
  assert.equal(without.away.record, null);
  assert.equal(JSON.stringify(withSeason).includes("robab"), false);
});

void test("a result at a neutral site is marked, and one at a side's own ground is not", () => {
  const played = { homeScore: 5, awayScore: 2 };
  assert.equal(resultFor(game({ ...played, neutralSite: true }), "nba:BOS")?.neutralSite, true);
  assert.equal(resultFor(game({ ...played, neutralSite: true }), "nba:NY")?.neutralSite, true);
  for (const none of [false, null]) {
    const r = resultFor(game({ ...played, neutralSite: none }), "nba:BOS");
    assert.ok(r);
    assert.equal("neutralSite" in r, false);
  }
});

void test("a neutral-site result names where it was played, and no other result does", () => {
  const played = { homeScore: 5, awayScore: 2 };
  assert.equal(
    resultFor(game({ ...played, neutralSite: true, venueName: "PSD Bank Dome" }), "nba:BOS")?.venue,
    "PSD Bank Dome",
  );
  for (const over of [{ neutralSite: true, venueName: null }, { neutralSite: false }]) {
    const r = resultFor(game({ ...played, ...over }), "nba:BOS");
    assert.ok(r);
    assert.equal("venue" in r, false);
  }
});

void test("a result past regular time carries how it ended", () => {
  const played = { homeScore: 3, awayScore: 2 };
  assert.equal(
    resultFor(game({ ...played, finalDetail: "Final/SO" }), "nba:BOS")?.finalDetail,
    "Final/SO",
  );
  assert.equal(
    resultFor(game({ ...played, finalDetail: "Final/SO" }), "nba:NY")?.finalDetail,
    "Final/SO",
  );
  for (const none of [null, ""]) {
    const r = resultFor(game({ ...played, finalDetail: none }), "nba:BOS");
    assert.ok(r);
    assert.equal("finalDetail" in r, false);
  }
});

void test("a tie settled on penalties carries both shootout scores from the team's side", () => {
  const settled = { homeScore: 2, awayScore: 2, homeShootout: 4, awayShootout: 3 };
  const home = resultFor(game(settled), "nba:BOS");
  assert.ok(home);
  assert.equal(home.outcome, "D");
  assert.equal(home.teamShootout, 4);
  assert.equal(home.opponentShootout, 3);
  const away = resultFor(game(settled), "nba:NY");
  assert.ok(away);
  assert.equal(away.teamShootout, 3);
  assert.equal(away.opponentShootout, 4);
  const oneSided = resultFor(game({ ...settled, awayShootout: null }), "nba:BOS");
  assert.ok(oneSided);
  assert.equal("teamShootout" in oneSided, false);
});
