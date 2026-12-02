import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupOf, injuryLoad, type InjuryLoadInput } from "./injury-load.ts";
import type { InjuryRow } from "./injuries.ts";
import { parseSnaps, playedKey, starterShare } from "./snaps.ts";

const row = (playerId: string, position: string, status: InjuryRow["status"]): InjuryRow => ({
  season: 2024,
  week: 5,
  team: "KC",
  playerId,
  position,
  status,
  filedMs: 0,
});
const rows = [
  row("ot1", "T", "Out"),
  row("og1", "G", "Questionable"),
  row("cb1", "CB", "Doubtful"),
  row("qb1", "QB", "Out"),
  row("wr9", "WR", "Out"),
];
const shares: Record<string, number> = { ot1: 0.98, og1: 0.95, cb1: 0.9, qb1: 1, wr9: 0.2 };
const input = (over: Partial<InjuryLoadInput> = {}): InjuryLoadInput => ({
  mode: "report",
  rows,
  shareOf: (id) => shares[id] ?? 0,
  playedGame: (id) => id === "og1",
  missProb: { Questionable: 0.3, Doubtful: 0.8 },
  ...over,
});

void describe("injuryLoad (Task 004 WS4)", () => {
  void it("report time: status probabilities on starter-level non-QBs, by group", () => {
    const l = injuryLoad(input());
    assert.ok(Math.abs(l.OL - 1.3) < 1e-12); // Out 1 + Questionable 0.3
    assert.equal(l.DB, 0.8);
    assert.equal(l.SKILL, 0); // the WR plays 20% of snaps: not a starter
    assert.equal(l.olCluster, 0); // 1.3 < 1.5
    assert.ok(Math.abs(l.starters - 2.1) < 1e-12);
  });
  void it("quarterbacks never count here (WS3 owns them)", () => {
    assert.equal(groupOf("QB"), null);
    assert.equal(injuryLoad(input({ rows: [row("qb1", "QB", "Out")] })).starters, 0);
  });
  void it("inactives time: listed starters who took no snap count 1; the cluster flag fires at two OL", () => {
    const l = injuryLoad(input({ mode: "inactives", playedGame: () => false }));
    assert.equal(l.OL, 2);
    assert.equal(l.olCluster, 1);
    const l2 = injuryLoad(input({ mode: "inactives" })); // og1 played
    assert.equal(l2.OL, 1);
  });
});

const PLAYERS = new Map([["pfr-a", "00-a"]]);
const SNAPS = `game_id,pfr_game_id,season,game_type,week,player,pfr_player_id,position,team,opponent,offense_snaps,offense_pct,defense_snaps,defense_pct,st_snaps,st_pct
2024_01_KC_BAL,x,2024,REG,1,A,pfr-a,T,KC,BAL,60,1,0,0,2,0.1
2024_02_KC_CIN,x,2024,REG,2,A,pfr-a,T,KC,CIN,30,0.5,0,0,2,0.1
2024_03_KC_ATL,x,2024,REG,3,A,pfr-a,T,KC,ATL,0,0,0,0,10,0.4`;

void describe("snaps", () => {
  const idx = parseSnaps(SNAPS, PLAYERS);
  const K1 = Date.parse("2024-09-08T17:00:00Z");
  const kick = (id: string) =>
    ({
      "2024_01_KC_BAL": K1,
      "2024_02_KC_CIN": K1 + 7 * 86_400_000,
      "2024_03_KC_ATL": K1 + 14 * 86_400_000,
    })[id];
  void it("role = mean snap share over finished games only (no look-ahead)", () => {
    assert.equal(starterShare(idx, "00-a", kick, K1 + 8 * 86_400_000, 2024), 0.75);
    assert.equal(starterShare(idx, "00-a", kick, K1 + 2 * 3_600_000, 2024), 0); // game 1 still in play
    assert.equal(starterShare(idx, "nobody", kick, K1 + 30 * 86_400_000, 2024), 0);
  });
  void it("a snap row means he played; special teams alone counts as active", () => {
    assert.equal(idx.played.has(playedKey("2024_03_KC_ATL", "00-a")), true);
    assert.equal(idx.played.has(playedKey("2024_04_KC_LAC", "00-a")), false);
  });
});
