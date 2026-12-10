/**
 * Task 118 — points by quarter from the play log: only a game in play or
 * finished, only a log that covers the game from the first quarter.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { liveStateAdapter, playByPlayAdapter } from "./adapter-live.ts";
import type { LiveGame } from "./visualization-types-p1.ts";

const game = (status: string, over: Record<string, unknown> = {}) => ({
  providerEventId: "401",
  homeTeam: "Seattle Seahawks",
  awayTeam: "Dallas Cowboys",
  status,
  homeScore: 21,
  awayScore: 10,
  ...over,
});
const totals = {
  covers: "the whole game up to asOf",
  asOf: "2026-12-10T02:41:00.000Z",
  home: { team: "Seattle Seahawks", totalYards: "312", firstDowns: "18", turnovers: "0" },
  away: { team: "Dallas Cowboys", totalYards: "201", firstDowns: "11", turnovers: "3" },
};
const live = (over: Record<string, unknown> = {}) => ({
  status: "ok",
  game: game("in_progress"),
  score: { home: 21, away: 10 },
  period: 3,
  clock: "7:01",
  possession: "nfl:SEA",
  scoreAsOf: "2026-12-10T02:42:10.000Z",
  teamTotals: totals,
  ...over,
});
const quarters = [
  { period: 1, pointsInPeriod: { home: 7, away: 3 }, inProgress: false },
  { period: 2, pointsInPeriod: { home: 7, away: 7 }, inProgress: false },
  { period: 3, pointsInPeriod: { home: 7, away: 0 }, inProgress: true },
];
const ctx = { steps: [] };

void describe("playByPlayAdapter", () => {
  const pbp = (status: string, over: Record<string, unknown> = {}) => ({
    status: "ok",
    game: game(status),
    quarters,
    teamTotals: totals,
    ...over,
  });

  void it("draws points by quarter and marks the quarter in play", () => {
    const [v] = playByPlayAdapter(pbp("in_progress"), ctx) as LiveGame[];
    assert.deepEqual(
      v.periods.map((p) => [p.period, p.home, p.away, p.inProgress]),
      [
        [1, 7, 3, false],
        [2, 7, 7, false],
        [3, 7, 0, true],
      ],
    );
    assert.equal(v.state, "in play");
    assert.equal(v.box.length, 3);
  });

  void it("says final for a finished game and keeps overtime as its own period", () => {
    const ot = [
      ...quarters.map((q) => ({ ...q, inProgress: false })),
      { period: 4, pointsInPeriod: { home: 0, away: 11 }, inProgress: false },
      { period: 5, pointsInPeriod: { home: 3, away: 0 }, inProgress: false },
    ];
    const [v] = playByPlayAdapter(pbp("final", { quarters: ot }), ctx) as LiveGame[];
    assert.equal(v.state, "final");
    assert.match(v.title, /\(final\)$/);
    assert.equal(v.periods.length, 5);
  });

  void it("leaves the box score to a live-state read of the same game that came first", () => {
    const earlier = {
      steps: [{ id: "s", tool: "get_live_game_state", status: "ok" as const, data: live() }],
    };
    assert.deepEqual((playByPlayAdapter(pbp("in_progress"), earlier)[0] as LiveGame).box, []);
  });

  void it("keeps its box score when the earlier live-state read found the game over", () => {
    const failed = {
      steps: [
        {
          id: "s",
          tool: "get_live_game_state",
          status: "ok" as const,
          data: { status: "not_found", game: game("final") },
        },
      ],
    };
    assert.equal((playByPlayAdapter(pbp("final"), failed)[0] as LiveGame).box.length, 3);
  });

  void it("draws no quarters when the play log does not start at the first one", () => {
    // Ingestion began in the second quarter: its row would carry the first quarter's points too.
    assert.deepEqual(
      playByPlayAdapter(pbp("in_progress", { quarters: quarters.slice(1) }), ctx),
      [],
    );
    const gap = [quarters[0], quarters[2]];
    assert.deepEqual(playByPlayAdapter(pbp("in_progress", { quarters: gap }), ctx), []);
  });

  void it("a play-by-play read that drew nothing does not take the box score from a later card", () => {
    const undrawable = {
      steps: [
        {
          id: "p",
          tool: "get_play_by_play",
          status: "ok" as const,
          data: pbp("in_progress", { quarters: quarters.slice(1) }),
        },
      ],
    };
    assert.equal((liveStateAdapter(live(), undrawable)[0] as LiveGame).box.length, 3);
  });

  void it("gives a game that has moved on a new card, and the same state the same one", () => {
    const first = liveStateAdapter(live(), ctx)[0];
    const same = liveStateAdapter(live(), ctx)[0];
    const later = liveStateAdapter(live({ clock: "2:15", score: { home: 28, away: 10 } }), ctx)[0];
    assert.equal(first.id, same.id);
    assert.notEqual(first.id, later.id);
  });

  void it("draws nothing for a game not started, without quarters, or unavailable", () => {
    assert.deepEqual(playByPlayAdapter(pbp("scheduled"), ctx), []);
    assert.deepEqual(playByPlayAdapter(pbp("final", { quarters: [] }), ctx), []);
    assert.deepEqual(playByPlayAdapter({ status: "unavailable", plays: null }, ctx), []);
    const noPoints = [{ period: 1, pointsInPeriod: null, inProgress: true }];
    const [v] = playByPlayAdapter(pbp("in_progress", { quarters: noPoints }), ctx) as LiveGame[];
    assert.deepEqual([v.periods[0]?.home, v.periods[0]?.away], [null, null]);
  });
});
