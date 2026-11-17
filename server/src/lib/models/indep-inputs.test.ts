import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clearEfficiencyCache, efficiencyFeatures, type EffIndex } from "./efficiency-indep.ts";
import { teamRatesAt, type TeamStatGame } from "./team-stats.ts";
import type { TeamGameLine } from "../forecast/team-strength/pbp.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";

const H = 3_600_000;
const W = 7 * 24 * H;
const K0 = Date.parse("2024-09-08T17:00:00Z");
const line = (
  gameId: string,
  team: string,
  opponent: string,
  epaPerPlay: number,
): TeamGameLine => ({
  gameId,
  season: 2024,
  week: 1,
  gameDate: "2024-09-08",
  seasonType: "REG",
  team,
  opponent,
  isHome: true,
  plays: 60,
  epaSum: 60 * epaPerPlay,
  successSum: 30,
  passPlays: 30,
  passEpaSum: 0,
  rushPlays: 30,
  rushEpaSum: 0,
});
const game = (k: number, neutral = false): BenchGame => ({
  gameId: "t",
  season: 2024,
  week: 2,
  seasonType: "REG",
  home: "A",
  away: "B",
  kickoffMs: k,
  neutral,
  homeScore: null,
  awayScore: null,
});

void describe("efficiencyFeatures (Task 005)", () => {
  const kick: Record<string, number> = { g1: K0, g2: K0 + 2 * H };
  const idx: EffIndex = {
    linesBySeason: new Map([
      [
        2024,
        [
          line("g1", "A", "C", 0.3),
          line("g1", "C", "A", -0.2),
          line("g2", "B", "D", -0.1),
          line("g2", "D", "B", 0.1),
        ],
      ],
    ]),
    kickoffOf: (id) => kick[id],
  };
  void it("better home offence and defence give positive differences", () => {
    clearEfficiencyCache();
    const f = efficiencyFeatures(idx, game(K0 + W), K0 + W - H, { priorPlays: 150 });
    assert.ok(f && f.dOff > 0 && f.dDef > 0, JSON.stringify(f));
    assert.equal(f.home, 1);
    assert.equal(
      efficiencyFeatures(idx, game(K0 + W, true), K0 + W - H, { priorPlays: 150 })?.home,
      0,
    );
  });
  void it("no look-ahead: a game still in play at the decision time adds nothing", () => {
    clearEfficiencyCache();
    const early = efficiencyFeatures(idx, game(K0 + 4 * H), K0 + 3.6 * H, { priorPlays: 150 }); // g1 known, g2 not
    assert.ok(early);
    assert.equal(early.dOff > 0, true); // A has a line, B does not
    const only = efficiencyFeatures(
      { ...idx, linesBySeason: new Map([[2024, idx.linesBySeason.get(2024)?.slice(0, 2) ?? []]]) },
      game(K0 + 4 * H),
      K0 + 3.6 * H,
      { priorPlays: 150 },
    );
    assert.deepEqual(early, only);
  });
  void it("a season without play-by-play is no forecast, never zeros", () => {
    assert.equal(
      efficiencyFeatures(idx, { ...game(K0), season: 2010 }, K0, { priorPlays: 150 }),
      null,
    );
  });
});

void describe("teamRatesAt (Task 005)", () => {
  const row = (
    gameId: string,
    season: number,
    team: string,
    opponent: string,
    yards: number,
    giveaways: number,
  ): TeamStatGame => ({
    gameId,
    season,
    team,
    opponent,
    yards,
    plays: 60,
    giveaways,
    sacks: 2,
    dropbacks: 35,
    penaltyYards: 50,
  });
  const rows = [
    row("p1", 2023, "A", "B", 300, 2),
    row("p1", 2023, "B", "A", 360, 0),
    row("c1", 2024, "A", "B", 420, 0),
    row("c1", 2024, "B", "A", 240, 3),
    row("c2", 2024, "A", "B", 600, 0),
    row("c2", 2024, "B", "A", 0, 9),
  ];
  const kick: Record<string, number> = { p1: K0 - 52 * W, c1: K0, c2: K0 + W };
  void it("blends this season's known games with last season as k games; defence from the opponent row", () => {
    const r = teamRatesAt(rows, "A", 2024, K0 + 4 * H, (id) => kick[id], 1);
    assert.ok(Math.abs(r.yppOff - (7 + 5) / 2) < 1e-12); // 420/60 = 7 this season, 300/60 = 5 last, k = 1
    assert.ok(Math.abs(r.takeaways - (3 + 0) / 2) < 1e-12);
    assert.ok(Math.abs(r.yppDef - (4 + 6) / 2) < 1e-12);
  });
  void it("no look-ahead: next week's game is not read", () => {
    const a = teamRatesAt(rows, "A", 2024, K0 + 4 * H, (id) => kick[id], 1);
    const b = teamRatesAt(rows.slice(0, 4), "A", 2024, K0 + 4 * H, (id) => kick[id], 1);
    assert.deepEqual(a, b);
  });
});
