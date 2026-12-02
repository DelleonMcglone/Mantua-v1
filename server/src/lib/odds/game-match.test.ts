import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { matchEvents, unmatchedGames, MATCH_WINDOW_MS } from "./game-match.ts";

const H = 3_600_000;
const K = Date.parse("2023-09-07T00:20:00Z");
const games = [
  { gameId: "2023_01_DET_KC", homeTeamKey: "nfl:KC", awayTeamKey: "nfl:DET", kickoffMs: K },
  {
    gameId: "2023_05_JAX_BUF",
    homeTeamKey: "nfl:BUF",
    awayTeamKey: "nfl:JAC",
    kickoffMs: K + 30 * 24 * H,
  },
  {
    gameId: "2023_09_KC_DET",
    homeTeamKey: "nfl:DET",
    awayTeamKey: "nfl:KC",
    kickoffMs: K + 60 * 24 * H,
  },
];
const ev = (id: string, home: string, away: string, commenceMs: number) => ({
  providerEventId: id,
  homeTeamName: home,
  awayTeamName: away,
  commenceMs,
});

void describe("matchEvents (Task 001)", () => {
  void it("teams plus kickoff within the window → matched", () => {
    const [r] = matchEvents([ev("e1", "Kansas City Chiefs", "Detroit Lions", K)], games);
    assert.ok(r);
    assert.equal(r.status, "matched");
    assert.equal(r.canonicalGameId, "2023_01_DET_KC");
    assert.equal(r.method, "teams+kickoff");
    assert.equal(r.homeAwaySwapped, false);
    assert.equal(r.kickoffDeltaMinutes, 0);
  });
  void it("a postponed game: the provider's old kickoff still matches within 72 h", () => {
    assert.equal(MATCH_WINDOW_MS, 72 * H);
    const [r] = matchEvents([ev("e2", "Kansas City Chiefs", "Detroit Lions", K - 71 * H)], games);
    assert.equal(r.status, "matched");
    assert.equal(r.kickoffDeltaMinutes, -71 * 60);
    const [far] = matchEvents([ev("e3", "Kansas City Chiefs", "Detroit Lions", K - 73 * H)], games);
    assert.equal(far.status, "unmatched");
    assert.equal(far.detail["reason"], "no_schedule_game_in_window");
  });
  void it("neutral site: swapped home/away is matched and flagged, the schedule's designation kept", () => {
    const [r] = matchEvents([ev("e4", "Detroit Lions", "Kansas City Chiefs", K)], games);
    assert.equal(r.status, "matched");
    assert.equal(r.canonicalGameId, "2023_01_DET_KC");
    assert.equal(r.homeAwaySwapped, true);
    assert.equal(r.method, "teams+kickoff-swapped");
  });
  void it("the rematch 60 days later is a different game, not ambiguous", () => {
    const [r] = matchEvents(
      [ev("e5", "Detroit Lions", "Kansas City Chiefs", K + 60 * 24 * H)],
      games,
    );
    assert.equal(r.canonicalGameId, "2023_09_KC_DET");
    assert.equal(r.homeAwaySwapped, false);
  });
  void it("an unknown team name is unmatched with the name in the detail", () => {
    const [r] = matchEvents([ev("e6", "Kansas City", "Detroit Lions", K)], games);
    assert.equal(r.status, "unmatched");
    assert.equal(r.detail["reason"], "unknown_team");
    assert.equal(r.detail["name"], "Kansas City");
    assert.equal(r.canonicalGameId, null);
  });
  void it("two schedule games for the same pair inside the window → ambiguous, both ids listed", () => {
    const twice = [...games, { ...games[0], gameId: "2023_01_DET_KC_dup", kickoffMs: K + 2 * H }];
    const [r] = matchEvents([ev("e7", "Kansas City Chiefs", "Detroit Lions", K)], twice);
    assert.equal(r.status, "ambiguous");
    assert.equal(r.canonicalGameId, null);
    assert.deepEqual(r.detail["candidates"], ["2023_01_DET_KC", "2023_01_DET_KC_dup"]);
  });
  void it("provider aliases: Jacksonville matches the JAX schedule row", () => {
    const [r] = matchEvents(
      [ev("e8", "Buffalo Bills", "Jacksonville Jaguars", K + 30 * 24 * H)],
      games,
    );
    assert.equal(r.canonicalGameId, "2023_05_JAX_BUF");
  });
});

void describe("unmatchedGames", () => {
  void it("lists schedule games no event matched", () => {
    const results = matchEvents([ev("e1", "Kansas City Chiefs", "Detroit Lions", K)], games);
    assert.deepEqual(
      unmatchedGames(games, results).map((g) => g.gameId),
      ["2023_05_JAX_BUF", "2023_09_KC_DET"],
    );
  });
});
