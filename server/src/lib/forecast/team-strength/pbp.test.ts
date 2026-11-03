import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parsePbp } from "./pbp.ts";

const CSV = [
  "game_id,season,week,game_date,season_type,home_team,away_team,posteam,defteam,play,play_type,epa,success",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,SEA,CHI,1,pass,0.5,1",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,SEA,CHI,1,run,-0.25,0",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,SEA,CHI,1,no_play,2.0,1",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,CHI,SEA,1,pass,1.0,1",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,CHI,SEA,0,kickoff,0.1,0",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,CHI,SEA,1,pass,NA,0",
  "2026_01_CHI_SEA,2026,1,2026-09-13,REG,SEA,CHI,,SEA,1,pass,0.3,1",
].join("\n");

void describe("parsePbp (Task 085)", () => {
  void it("one line per game and offence, real plays only, EPA and success summed", () => {
    const lines = parsePbp(CSV);
    assert.equal(lines.length, 2);
    const sea = lines.find((l) => l.team === "SEA");
    const chi = lines.find((l) => l.team === "CHI");
    assert.ok(sea && chi);
    assert.deepEqual(
      {
        plays: sea.plays,
        epa: sea.epaSum,
        succ: sea.successSum,
        pass: sea.passPlays,
        rush: sea.rushPlays,
        home: sea.isHome,
        opp: sea.opponent,
      },
      { plays: 2, epa: 0.25, succ: 1, pass: 1, rush: 1, home: true, opp: "CHI" },
    );
    // CHI: one real pass (1.0); the kickoff (play 0), the NA-EPA play and the blank-posteam play are dropped.
    assert.deepEqual(
      { plays: chi.plays, epa: chi.epaSum, home: chi.isHome },
      { plays: 1, epa: 1.0, home: false },
    );
    assert.equal(sea.gameDate, "2026-09-13");
    assert.equal(sea.seasonType, "REG");
  });

  void it("refuses a file without the EPA column rather than guessing", () => {
    assert.throws(() => parsePbp("game_id,season\n1,2026"), /missing column/);
  });
});
