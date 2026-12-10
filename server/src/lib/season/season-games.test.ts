/**
 * Task 115 — season games from stored rows: only finished games of the
 * season, preseason out, twins merged, the last line before kickoff,
 * points per quarter that must add up to the final score.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { buildSeasonGames, type SeasonEventInput } from "./season-games.ts";

const KICK = new Date("2026-11-01T18:00:00Z");
const ev = (over: Partial<SeasonEventInput> = {}): SeasonEventInput => ({
  providerEventId: "e1",
  startsAt: KICK,
  status: "final",
  seasonType: "regular",
  homeTeamKey: "nfl:KC",
  awayTeamKey: "nfl:DEN",
  homeTeam: "Kansas City Chiefs",
  awayTeam: "Denver Broncos",
  homeScore: 24,
  awayScore: 17,
  teamTotals: { home: { turnovers: "1" }, away: { turnovers: "3" } },
  ...over,
});
const at = (iso: string) => new Date(iso);

void describe("buildSeasonGames", () => {
  void it("keeps finished games of the season and drops the rest", () => {
    const games = buildSeasonGames(2026, [
      ev(),
      ev({ providerEventId: "live", status: "in_progress" }),
      ev({ providerEventId: "pre", seasonType: "preseason" }),
      ev({ providerEventId: "old", startsAt: at("2025-11-01T18:00:00Z") }),
      ev({ providerEventId: "nokey", homeTeamKey: null }),
      ev({
        providerEventId: "post",
        seasonType: "postseason",
        startsAt: at("2027-01-10T18:00:00Z"),
      }),
    ]);
    assert.deepEqual(
      games.map((g) => [g.providerEventId, g.phase]),
      [
        ["e1", "regular"],
        ["post", "postseason"],
      ],
    );
  });

  void it("takes the last line before kickoff, and the last spread before kickoff", () => {
    const [g] = buildSeasonGames(2026, [ev()], {
      lines: {
        e1: [
          { observedAt: at("2026-10-30T12:00:00Z"), homeImpliedBps: 6000, spread: "-3" },
          { observedAt: at("2026-11-01T17:00:00Z"), homeImpliedBps: 6500, spread: null },
          { observedAt: at("2026-11-01T18:00:00Z"), homeImpliedBps: 9000, spread: "-14" },
        ],
      },
    });
    assert.equal(g.closingHomeBps, 6500);
    assert.equal(g.closingHomeSpread, -3);
  });

  void it("counts points per quarter only when they add up to the final", () => {
    const plays = [
      { sequence: 1, period: 1, homeScore: 7, awayScore: 0 },
      { sequence: 2, period: 2, homeScore: 7, awayScore: 10 },
      { sequence: 3, period: 4, homeScore: 24, awayScore: 17 },
    ];
    const [g] = buildSeasonGames(2026, [ev()], { scoringPlays: { e1: plays } });
    assert.deepEqual(g.periodPoints, { home: [7, 0, 0, 17], away: [0, 10, 0, 7] });
    const [short] = buildSeasonGames(2026, [ev()], { scoringPlays: { e1: plays.slice(0, 2) } });
    assert.equal(short.periodPoints, null);
  });

  void it("reads turnovers from the box score, and null when absent or not a count", () => {
    assert.deepEqual(buildSeasonGames(2026, [ev()])[0].turnovers, { home: 1, away: 3 });
    const bad = ev({ teamTotals: { home: { turnovers: "-" }, away: { turnovers: "2" } } });
    assert.equal(buildSeasonGames(2026, [bad])[0].turnovers, null);
    assert.equal(buildSeasonGames(2026, [ev({ teamTotals: null })])[0].turnovers, null);
  });

  void it("merges twin rows of one game, keeping each field from whichever row has it", () => {
    const twin = ev({
      providerEventId: "sr-1",
      startsAt: new Date(KICK.getTime() + 3_600_000),
      teamTotals: null,
    });
    const games = buildSeasonGames(2026, [twin, ev()], {
      lines: {
        "sr-1": [{ observedAt: at("2026-10-31T12:00:00Z"), homeImpliedBps: 6100, spread: "-2.5" }],
      },
    });
    assert.equal(games.length, 1);
    assert.equal(games[0].closingHomeBps, 6100);
    assert.deepEqual(games[0].turnovers, { home: 1, away: 3 });
  });
});
