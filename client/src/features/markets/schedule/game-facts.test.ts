import assert from "node:assert/strict";
import { test } from "node:test";

import { formLine, recordLine, resultLine, sinceLine, type TeamResult } from "./game-facts.ts";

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
