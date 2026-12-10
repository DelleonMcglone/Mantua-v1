/**
 * Task 118 — the scoreboard: only games in play or finished, only what the
 * play log and box score carry.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { liveStateAdapter } from "./adapter-live.ts";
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
const ctx = { steps: [] };

void describe("liveStateAdapter", () => {
  void it("draws score, period, clock, possession and the box score with its time", () => {
    const [v] = liveStateAdapter(live(), ctx) as LiveGame[];
    assert.deepEqual(
      [v.homeScore, v.awayScore, v.period, v.clock, v.possession, v.state],
      [21, 10, 3, "7:01", "SEA", "in play"],
    );
    // Two times, kept apart: the score's last poll and the box score's own.
    assert.equal(v.asOf, "2026-12-10T02:42:10.000Z");
    assert.equal(v.boxAsOf, "2026-12-10T02:41:00.000Z");
    assert.deepEqual(v.box[0], {
      key: "totalYards",
      label: "Total yards",
      home: "312",
      away: "201",
    });
    assert.deepEqual(
      v.box.map((b) => b.key),
      ["totalYards", "firstDowns", "turnovers"],
    );
  });

  void it("leaves out what the play log does not carry, and draws nothing unless in play", () => {
    const [bare] = liveStateAdapter(
      live({ period: null, clock: null, possession: null, teamTotals: null, scoreAsOf: null }),
      ctx,
    ) as LiveGame[];
    assert.deepEqual(
      [bare.period, bare.clock, bare.possession, bare.box, bare.asOf, bare.boxAsOf],
      [null, null, null, [], null, null],
    );
    assert.match(bare.notes.at(-1) ?? "", /does not say when the score was taken/);
    assert.deepEqual(liveStateAdapter({ status: "not_found", game: game("final") }, ctx), []);
    assert.deepEqual(liveStateAdapter(live({ game: game("final") }), ctx), []);
    assert.deepEqual(liveStateAdapter({ status: "ok" }, ctx), []);
  });
});
