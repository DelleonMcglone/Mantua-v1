import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formLine,
  recordLine,
  resultLine,
  sinceLine,
  type TeamResult,
  ordinal,
  standingLine,
  standingsAsOf,
  type TeamStanding,
} from "./game-facts.ts";

const NOW = Date.parse("2026-12-14T03:00:00Z");

const result = (over: Partial<TeamResult>): TeamResult => ({
  date: "2026-12-10T17:00:00.000Z",
  opponent: "NY",
  home: true,
  teamScore: 110,
  opponentScore: 99,
  outcome: "W",
  ...over,
});

void test("a result reads as outcome, score, where and when", () => {
  assert.equal(resultLine(result({}), "en-US", NOW), "W 110-99 vs NY, Dec 10");
  assert.equal(
    resultLine(
      result({ home: false, outcome: "L", teamScore: 95, opponentScore: 101, opponent: "MIA" }),
      "en-US",
      NOW,
    ),
    "L 95-101 at MIA, Dec 10",
  );
});

void test("a result from about a year back carries its year", () => {
  const now = Date.parse("2026-12-14T03:00:00Z");
  const bowl = result({
    date: "2025-12-23T20:00:00.000Z",
    outcome: "L",
    teamScore: 16,
    opponentScore: 27,
    opponent: "WKU",
  });
  assert.equal(resultLine(bowl, "en-US", now), "L 16-27 vs WKU, Dec 23, 2025");
  // This season's opener, three months back, does not.
  assert.equal(
    resultLine(result({ date: "2026-09-05T17:00:00.000Z" }), "en-US", now),
    "W 110-99 vs NY, Sep 5",
  );
});

void test("a run of results is counted in words", () => {
  assert.equal(formLine([]), null);
  assert.equal(formLine([result({})]), "1 win");
  assert.equal(
    formLine([result({}), result({}), result({ outcome: "L" }), result({ outcome: "D" })]),
    "2 wins, 1 loss, 1 draw",
  );
});

void test("the card says how far back its results go", () => {
  assert.equal(sinceLine({ resultsSince: null }), null);
  assert.equal(
    sinceLine({ resultsSince: "2026-12-01T17:00:00.000Z" }, "en-US"),
    "Results since December 1 only. This is not a season record.",
  );
});

void test("a stored record names the date it counts from", () => {
  const since = "2026-10-22T23:30:00.000Z";
  assert.equal(
    recordLine({ wins: 14, losses: 9, draws: 0, since }, "en-US", "America/New_York"),
    "Since Oct 22: 14 wins, 9 losses",
  );
  assert.equal(
    recordLine({ wins: 1, losses: 0, draws: 3, since }, "en-US", "America/New_York"),
    "Since Oct 22: 1 win, 3 draws",
  );
});

const standing = (over: Partial<TeamStanding> = {}): TeamStanding => ({
  place: 2,
  of: 15,
  group: "Eastern Conference",
  record: "17-8",
  points: null,
  season: "2026-27",
  updatedAt: Date.parse("2026-12-13T15:15:00Z"),
  ...over,
});

void test("ordinals", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 36, 111].map(ordinal), [
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
    "12th",
    "13th",
    "21st",
    "22nd",
    "23rd",
    "36th",
    "111th",
  ]);
});

void test("a side's place in the table reads the way its sport does", () => {
  assert.equal(standingLine(standing()), "2nd of 15 in Eastern Conference · 17-8");
  // Soccer: one table, ranked by points; its W-D-L record is left out.
  assert.equal(
    standingLine(standing({ place: 12, of: 20, group: null, record: "5-5-4", points: 20 })),
    "12th of 20 · 20 points",
  );
  assert.equal(
    standingLine(standing({ place: 1, of: 36, group: null, record: "0-1-0", points: 1 })),
    "1st of 36 · 1 point",
  );
  // Hockey's record already carries the points.
  assert.equal(
    standingLine(standing({ place: 3, of: 16, record: "22-9-4, 48 PTS", points: 48 })),
    "3rd of 16 in Eastern Conference · 22-9-4, 48 PTS",
  );
  // College: the conference and the record, no place.
  assert.equal(
    standingLine(standing({ place: null, of: 14, group: "American Conference", record: "7-5" })),
    "American Conference · 7-5",
  );
  assert.equal(standingLine(standing({ record: null })), "2nd of 15 in Eastern Conference");
  // A ranked college team: its place in the national poll comes first.
  assert.equal(
    standingLine(
      standing({
        place: null,
        of: 18,
        group: "Big Ten Conference",
        record: "9-1",
        ranking: { place: 6, poll: "AP Top 25 (Week 6)" },
      }),
    ),
    "No. 6 in AP Top 25 (Week 6) · Big Ten Conference · 9-1",
  );
});

void test("the card says which day the table is from", () => {
  assert.equal(
    standingsAsOf(Date.parse("2026-12-13T15:15:00Z"), "en-US", "UTC"),
    "Table places as of Dec 13.",
  );
});

test("a result at a neutral site says so, and one at a side's own ground does not", () => {
  assert.equal(
    resultLine(result({ neutralSite: true }), "en-US", NOW),
    "W 110-99 vs NY, Dec 10, neutral site",
  );
  assert.doesNotMatch(resultLine(result({ neutralSite: false }), "en-US", NOW), /neutral/);
});

test("a neutral-site result names where it was played when that is known", () => {
  assert.equal(
    resultLine(result({ neutralSite: true, venue: "PSD Bank Dome" }), "en-US", NOW),
    "W 110-99 vs NY, Dec 10, neutral site at PSD Bank Dome",
  );
  assert.doesNotMatch(resultLine(result({ venue: "TD Garden" }), "en-US", NOW), /TD Garden/);
});

void test("a result past regular time says how it ended after the score", () => {
  const base = {
    date: "2026-12-10T00:00:00.000Z",
    opponent: "BOS",
    home: true,
    teamScore: 3,
    opponentScore: 2,
    outcome: "W" as const,
  };
  const now = Date.parse("2026-12-14T00:00:00Z");
  assert.match(
    resultLine({ ...base, finalDetail: "Final/SO" }, "en-US", now),
    /^W 3-2 \(shootout\) vs BOS, /,
  );
  assert.match(
    resultLine({ ...base, finalDetail: "Final/2OT" }, "en-US", now),
    /^W 3-2 \(2 overtimes\) vs BOS, /,
  );
  assert.match(resultLine({ ...base, finalDetail: "Final" }, "en-US", now), /^W 3-2 vs BOS, /);
  assert.match(resultLine(base, "en-US", now), /^W 3-2 vs BOS, /);
});

void test("a tie settled on penalties says who went through", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  const tie = result({ outcome: "D", teamScore: 2, opponentScore: 2, finalDetail: "FT-Pens" });
  assert.match(
    resultLine({ ...tie, teamShootout: 4, opponentShootout: 3 }, "en-US", now),
    /^D 2-2 \(won 4-3 on penalties\) vs /,
  );
  assert.match(
    resultLine({ ...tie, teamShootout: 5, opponentShootout: 6 }, "en-US", now),
    /^D 2-2 \(lost 5-6 on penalties\) vs /,
  );
  // Without the shootout scores it still says it went to penalties.
  assert.match(resultLine(tie, "en-US", now), /^D 2-2 \(penalties\) vs /);
  // It still counts as a draw, and as a game past regular time.
  assert.equal(
    formLine([{ ...tie, teamShootout: 4, opponentShootout: 3 }]),
    "1 draw (1 past regular time)",
  );
});

void test("the form line says how many of the games went past regular time", () => {
  assert.equal(
    formLine([
      result({ finalDetail: "Final/OT" }),
      result({ outcome: "L", finalDetail: "Final/SO" }),
      result({}),
      result({ outcome: "L", finalDetail: "Final" }),
    ]),
    "2 wins, 2 losses (2 past regular time)",
  );
  assert.equal(formLine([result({}), result({ outcome: "L" })]), "1 win, 1 loss");
});
