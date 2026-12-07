import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultSide,
  normaliseQuery,
  searchEvents,
  teamPosition,
  type SearchEvent,
} from "./search.ts";

const NOW = Date.parse("2026-12-07T18:00:00Z");

const ev = (over: Partial<SearchEvent>): SearchEvent => ({
  id: "e1",
  providerEventId: "401",
  homeTeam: "Chicago Bears",
  awayTeam: "Jacksonville Jaguars",
  homeTeamKey: "nfl:CHI",
  awayTeamKey: "nfl:JAC",
  startsAt: new Date("2026-12-13T18:00:00Z"),
  status: "scheduled",
  homeWinProbabilityBps: 6080,
  ...over,
});

const bearsJags = ev({});
const bearsPackers = ev({
  id: "e2",
  providerEventId: "402",
  homeTeam: "Green Bay Packers",
  awayTeam: "Chicago Bears",
  homeTeamKey: "nfl:GB",
  awayTeamKey: "nfl:CHI",
  startsAt: new Date("2026-12-20T18:00:00Z"),
});
const giants = ev({
  id: "e3",
  providerEventId: "403",
  homeTeam: "New York Giants",
  awayTeam: "Dallas Cowboys",
  homeTeamKey: "nfl:NYG",
  awayTeamKey: "nfl:DAL",
});
const ALL = [bearsPackers, bearsJags, giants];

void describe("finding a game from one search", () => {
  void it("normalises punctuation: an en dash, an at sign, capitals", () => {
    assert.equal(normaliseQuery("Bears–Jaguars"), "bears jaguars");
    assert.equal(normaliseQuery(" CHI @ JAX "), "chi jax");
  });

  void it("a matchup names one game, priced for the team named first", () => {
    const hits = searchEvents(ALL, "Bears–Jaguars", NOW);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].event.providerEventId, "401");
    assert.equal(hits[0].side, "home");
    assert.equal(hits[0].teamsMatched, 2);
    assert.equal(searchEvents(ALL, "jaguars at bears", NOW)[0].side, "away");
  });

  void it("a sentence works: 'where can I trade Bears Jaguars'", () => {
    const hits = searchEvents(ALL, "where can I trade Bears Jaguars", NOW);
    assert.deepEqual(
      hits.map((h) => h.event.providerEventId),
      ["401"],
    );
  });

  void it("one team returns each of its open games, soonest first", () => {
    const hits = searchEvents(ALL, "bears", NOW);
    assert.deepEqual(
      hits.map((h) => [h.event.providerEventId, h.side]),
      [
        ["401", "home"],
        ["402", "away"],
      ],
    );
  });

  void it("a city or a full name matches", () => {
    assert.equal(searchEvents(ALL, "Jacksonville", NOW)[0].side, "away");
    assert.equal(searchEvents(ALL, "new york giants", NOW)[0].event.providerEventId, "403");
  });

  void it("abbreviations match in a short search or in capitals, either spelling", () => {
    assert.equal(searchEvents(ALL, "chi jax", NOW)[0].event.providerEventId, "401");
    assert.equal(searchEvents(ALL, "JAX", NOW)[0].side, "away");
    assert.equal(teamPosition("what was the price", "Washington Commanders", "WAS"), -1);
    assert.ok(teamPosition("price of WAS today", "Washington Commanders", "WAS") >= 0);
  });

  void it("a chosen side overrides the search's order", () => {
    const hit = searchEvents(ALL, "bears jaguars", NOW, "away")[0];
    assert.equal(hit.side, "away");
    assert.equal(hit.sideReason, "chosen");
  });

  void it("finals, postponed and long-past games are not offered; a live game is", () => {
    const final = ev({ status: "final" });
    const stale = ev({ startsAt: new Date(NOW - 9 * 3_600_000) });
    const live = ev({ status: "in_progress", startsAt: new Date(NOW - 2 * 3_600_000) });
    assert.equal(searchEvents([final, stale], "bears", NOW).length, 0);
    assert.equal(searchEvents([live], "bears", NOW).length, 1);
  });

  void it("the same game listed twice is returned once", () => {
    const twin = ev({ id: "e9", providerEventId: "999" });
    assert.equal(searchEvents([bearsJags, twin], "bears jaguars", NOW).length, 1);
  });

  void it("nothing named, nothing returned", () => {
    assert.equal(searchEvents(ALL, "who wins tonight", NOW).length, 0);
  });

  void it("with no search text the side is the sportsbook favourite, else home", () => {
    assert.deepEqual(defaultSide({ homeWinProbabilityBps: 3900 }), {
      side: "away",
      sideReason: "sportsbook favourite",
    });
    assert.deepEqual(defaultSide({ homeWinProbabilityBps: null }), {
      side: "home",
      sideReason: "home team",
    });
  });
});
