import assert from "node:assert/strict";
import { test } from "node:test";

import { hasRankedTeam, matchesTeam, normalize } from "./team-filter.ts";

const game = (home: [string, string], away: [string, string]) => ({
  home: { name: home[0], abbreviation: home[1] },
  away: { name: away[0], abbreviation: away[1] },
});
type Game = Parameters<typeof matchesTeam>[0];
const g = (home: [string, string], away: [string, string]): Game => game(home, away) as Game;

const UNC_DUKE = g(["North Carolina Tar Heels", "UNC"], ["Duke Blue Devils", "DUKE"]);

void test("text is compared without case, accents or punctuation", () => {
  assert.equal(normalize("  São José St. "), "sao jose st");
  assert.equal(normalize("Texas A&M"), "texas a m");
});

void test("an empty search matches every game", () => {
  assert.equal(matchesTeam(UNC_DUKE, ""), true);
  assert.equal(matchesTeam(UNC_DUKE, "   "), true);
});

void test("a team is found by the start of any word of its name, or its abbreviation", () => {
  for (const q of [
    "duke",
    "DUK",
    "blue dev",
    "carolina",
    "north car",
    "unc",
    "tar heels",
    "heel",
  ]) {
    assert.equal(matchesTeam(UNC_DUKE, q), true, q);
  }
  for (const q of ["uke", "kansas", "arolina"]) {
    assert.equal(matchesTeam(UNC_DUKE, q), false, q);
  }
});

void test("all the words must fit the same side", () => {
  assert.equal(matchesTeam(UNC_DUKE, "north duke"), false);
  const split = g(["North Texas Mean Green", "UNT"], ["Coastal Carolina Chanticleers", "CCU"]);
  assert.equal(matchesTeam(split, "north carolina"), false);
});

void test("accented club names are found without typing the accent", () => {
  const club = g(["Atlético Madrid", "ATM"], ["Bayern München", "BAY"]);
  assert.equal(matchesTeam(club, "atletico"), true);
  assert.equal(matchesTeam(club, "munchen"), true);
});

void test("a game has a ranked team when either side has a ranking", () => {
  assert.equal(hasRankedTeam({ home: { rank: 4 }, away: {} }), true);
  assert.equal(hasRankedTeam({ home: {}, away: { rank: 25 } }), true);
  assert.equal(hasRankedTeam({ home: {}, away: {} }), false);
});
