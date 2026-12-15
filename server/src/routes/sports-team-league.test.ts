import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseTeamLeague } from "./sports-team-league.ts";

void describe("chooseTeamLeague (D-183)", () => {
  void it("keeps the NFL when it has a team of that name", () => {
    assert.equal(
      chooseTeamLeague(
        [
          { teamId: "a", league: "mlb" },
          { teamId: "b", league: "nfl" },
        ],
        "mlb",
      ),
      "nfl",
    );
  });
  void it("otherwise opens the league whose team plays soonest", () => {
    assert.equal(
      chooseTeamLeague(
        [
          { teamId: "a", league: "epl" },
          { teamId: "b", league: "ucl" },
        ],
        "ucl",
      ),
      "ucl",
    );
  });
  void it("falls back to the first match with no game ahead, and null with none", () => {
    assert.equal(chooseTeamLeague([{ teamId: "a", league: "nba" }], null), "nba");
    assert.equal(chooseTeamLeague([], null), null);
  });
});
