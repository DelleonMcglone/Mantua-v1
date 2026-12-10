/**
 * Task 115 — a team's season trends from its finished games.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { teamTrends } from "./trends.ts";
import { seasonGame, week } from "./fixtures.ts";

const P = (home: number[], away: number[]) => ({ home, away });

void describe("teamTrends", () => {
  void it("averages points per quarter from the team's side, overtime apart", () => {
    const games = [
      seasonGame({
        id: "a",
        at: week(0),
        home: "nfl:KC",
        away: "nfl:DEN",
        score: [24, 17],
        periods: P([7, 3, 7, 7], [0, 10, 0, 7]),
      }),
      seasonGame({
        id: "b",
        at: week(1),
        home: "nfl:LV",
        away: "nfl:KC",
        score: [20, 23],
        periods: P([0, 10, 7, 3, 0], [7, 7, 0, 6, 3]),
      }),
      seasonGame({ id: "c", at: week(2), home: "nfl:KC", away: "nfl:LAC", score: [10, 13] }),
    ];
    const q = teamTrends("nfl:KC", games).quarters;
    assert.equal(q.games, 2);
    assert.deepEqual(q.pointsFor, [7, 5, 3.5, 6.5]);
    assert.deepEqual(q.pointsAgainst, [0, 10, 3.5, 5]);
    assert.deepEqual(q.overtime, { games: 1, pointsFor: 3, pointsAgainst: 0 });
  });

  void it("counts turnovers both ways and the close-game record", () => {
    const games = [
      seasonGame({
        id: "a",
        at: week(0),
        home: "nfl:KC",
        away: "nfl:DEN",
        score: [24, 17],
        turnovers: [1, 3],
      }),
      seasonGame({
        id: "b",
        at: week(1),
        home: "nfl:LV",
        away: "nfl:KC",
        score: [30, 10],
        turnovers: [0, 2],
      }),
      seasonGame({ id: "c", at: week(2), home: "nfl:KC", away: "nfl:LAC", score: [20, 20] }),
    ];
    const t = teamTrends("nfl:KC", games);
    assert.deepEqual(t.turnovers, {
      games: 2,
      committedPerGame: 1.5,
      forcedPerGame: 1.5,
      marginPerGame: 0,
    });
    assert.deepEqual(t.closeGames, { games: 2, wins: 1, losses: 0, ties: 1 });
    assert.deepEqual(t.record, { wins: 1, losses: 1, ties: 1 });
  });

  void it("compares the last four games with the ones before, with a noise label", () => {
    const margins = [-14, -10, -12, -9, -11, -13, 10, 14, 12, 9];
    const games = margins.map((m, n) =>
      seasonGame({
        id: `g${String(n)}`,
        at: week(n),
        home: "nfl:KC",
        away: "nfl:DEN",
        score: [20 + Math.max(m, 0), 20 - Math.min(m, 0)],
      }),
    );
    const f = teamTrends("nfl:KC", games).recentForm;
    assert.equal(f.games, 4);
    assert.equal(f.avgMargin, 11.3);
    assert.equal(f.earlierAvgMargin, -11.5);
    assert.equal(f.label, "better lately");
    assert.equal(teamTrends("nfl:KC", games.slice(0, 8)).recentForm.label, "too few to judge");
  });

  void it("records results against teams with a winning record now", () => {
    const games = [
      // BUF 2-0 (a winning team), DEN 0-2.
      seasonGame({ id: "a", at: week(0), home: "nfl:BUF", away: "nfl:DEN", score: [30, 10] }),
      seasonGame({ id: "b", at: week(1), home: "nfl:KC", away: "nfl:BUF", score: [17, 20] }),
      seasonGame({ id: "c", at: week(2), home: "nfl:KC", away: "nfl:DEN", score: [27, 3] }),
    ];
    assert.deepEqual(teamTrends("nfl:KC", games).vsWinningTeams, {
      games: 1,
      wins: 0,
      losses: 1,
      ties: 0,
      avgMargin: -3,
    });
  });

  void it("keeps the playoff record apart", () => {
    const games = [
      seasonGame({ id: "a", at: week(0), home: "nfl:KC", away: "nfl:DEN", score: [24, 17] }),
      seasonGame({
        id: "p",
        at: week(18),
        phase: "postseason",
        home: "nfl:KC",
        away: "nfl:BUF",
        score: [27, 24],
      }),
    ];
    const t = teamTrends("nfl:KC", games);
    assert.deepEqual(t.record, { wins: 1, losses: 0, ties: 0 });
    assert.deepEqual(t.playoffRecord, { wins: 1, losses: 0, ties: 0 });
  });

  void it("judges an opponent's record without its games against this team", () => {
    const games = [
      // DEN beat KC twice and split with everyone else: 3-1 overall, 1-1 without KC.
      seasonGame({ id: "a", at: week(0), home: "nfl:DEN", away: "nfl:KC", score: [20, 10] }),
      seasonGame({ id: "b", at: week(1), home: "nfl:KC", away: "nfl:DEN", score: [10, 20] }),
      seasonGame({ id: "c", at: week(2), home: "nfl:DEN", away: "nfl:LV", score: [10, 20] }),
      seasonGame({ id: "d", at: week(3), home: "nfl:BUF", away: "nfl:DEN", score: [0, 30] }),
    ];
    assert.equal(teamTrends("nfl:KC", games).vsWinningTeams.games, 0);
  });
});
