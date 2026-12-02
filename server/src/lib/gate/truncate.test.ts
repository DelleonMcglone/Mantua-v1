/**
 * Task 011 — future-data truncation for the look-ahead audit: at time T,
 * every game not final by T loses its score, recorded starters, QB and
 * snap rows, play-by-play and team stats; injury rows filed after T and
 * closing lines of games not yet kicked off are removed; everything known
 * by T is kept.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildContext } from "../adjust/context.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";
import type { ModelData } from "../../scripts/models-data.ts";
import { truncateAt } from "./truncate.ts";

const H = 3_600_000;
const g = (id: string, week: number, k: number): BenchGame => ({
  gameId: id,
  season: 2025,
  week,
  seasonType: "REG",
  home: "A",
  away: "B",
  kickoffMs: k,
  neutral: false,
  homeScore: 20,
  awayScore: 10,
});
const games = [g("2025_01_B_A", 1, 0), g("2025_02_B_A", 2, 100 * H)];
const extras = new Map(
  games.map((x) => [
    x.gameId,
    {
      gameId: x.gameId,
      homeRest: 7,
      awayRest: 7,
      neutral: false,
      international: false,
      kickoffHourEt: 13,
      homeQb: "qa",
      awayQb: "qb",
    },
  ]),
);
const inj = [
  {
    season: 2025,
    week: 2,
    team: "A",
    playerId: "p1",
    position: "WR",
    status: "Out" as const,
    filedMs: 50 * H,
  },
  {
    season: 2025,
    week: 2,
    team: "A",
    playerId: "p2",
    position: "WR",
    status: "Out" as const,
    filedMs: 99 * H,
  },
];
const snaps = {
  byPlayer: new Map([["p1", games.map((x) => ({ gameId: x.gameId, season: 2025, share: 1 }))]]),
  played: new Set(games.map((x) => `${x.gameId}|p1`)),
};
const data: ModelData = {
  ctx: buildContext(
    games,
    extras,
    inj,
    new Map([
      [
        "qa",
        games.map((x) => ({
          playerId: "qa",
          season: 2025,
          gameId: x.gameId,
          team: "A",
          dropbacks: 30,
          epa: 0.1,
        })),
      ],
    ]),
    snaps,
  ),
  linesBySeason: new Map([
    [
      2025,
      games.map(
        (x) =>
          ({
            gameId: x.gameId,
            season: 2025,
            week: x.week,
            gameDate: "",
            seasonType: "REG",
            team: "A",
            opponent: "B",
            isHome: true,
            plays: 60,
          }) as never,
      ),
    ],
  ]),
  teamStats: games.map(
    (x) => ({ gameId: x.gameId, season: 2025, team: "A", opponent: "B" }) as never,
  ),
  closing: new Map(games.map((x) => [x.gameId, 0.6])),
};

describe("truncateAt", () => {
  const t = truncateAt(data, 99 * H - 1);
  it("keeps what was final by T and blanks the game still to be played", () => {
    assert.equal(t.ctx.games[0].homeScore, 20);
    assert.equal(t.ctx.games[1].homeScore, null);
    assert.equal(t.ctx.extras.get("2025_02_B_A")?.homeQb, null);
    assert.equal(t.ctx.extras.get("2025_01_B_A")?.homeQb, "qa");
  });
  it("drops post-T injury rows, snaps, QB games, play-by-play, team stats and closing lines", () => {
    const rows = [...t.ctx.injuries.values()].flat().map((r) => r.playerId);
    assert.deepEqual(rows, ["p1"]);
    assert.equal(t.ctx.snaps.played.has("2025_02_B_A|p1"), false);
    assert.equal(t.ctx.snaps.played.has("2025_01_B_A|p1"), true);
    assert.equal(t.ctx.qbGames.get("qa")?.length, 1);
    assert.equal(t.linesBySeason.get(2025)?.length, 1);
    assert.equal(t.teamStats.length, 1);
    assert.equal(t.closing.has("2025_02_B_A"), false);
  });
});
