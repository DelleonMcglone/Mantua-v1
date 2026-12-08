import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { scheduleGames, scheduleWindow, type ScheduleRow } from "./schedule-read.ts";

const row = (startsAt: string, away: string, home: string, over: Partial<ScheduleRow> = {}) => ({
  providerEventId: `ev-${startsAt.slice(0, 10)}`,
  startsAt: new Date(startsAt),
  awayTeam: away,
  homeTeam: home,
  awayTeamKey: null,
  homeTeamKey: null,
  status: "scheduled",
  awayScore: 0,
  homeScore: 0,
  ...over,
});

// Seattle's 2026 week: Monday night against Dallas, then Sunday at the Giants.
const ROWS: ScheduleRow[] = [
  row("2026-12-06T18:00:00Z", "Chicago Bears", "Green Bay Packers", { status: "final" }),
  row("2026-12-08T01:15:00Z", "Dallas Cowboys", "Seattle Seahawks", {
    status: "final",
    awayScore: 10,
    homeScore: 36,
  }),
  row("2026-12-13T18:00:00Z", "Seattle Seahawks", "New York Giants"),
];
const NOW = new Date("2026-12-08T14:00:00Z");

void describe("get_nfl_schedule — Eastern days (2026-12-08 postmortem)", () => {
  void it("a Monday-night game is on Monday, not on Tuesday's UTC date", () => {
    const w = scheduleWindow({ from: "2026-12-07", to: "2026-12-07" }, NOW);
    const games = scheduleGames(ROWS, { team: "Seattle" }, w);
    assert.equal(games.length, 1);
    assert.deepEqual(
      [
        games[0]?.providerEventId,
        games[0]?.kickoffEastern,
        games[0]?.homeScore,
        games[0]?.awayScore,
      ],
      ["ev-2026-12-08", "Mon 2026-12-07 20:15 EST", 36, 10],
    );
  });
  void it("asking for the UTC date of that game (Tuesday) does not find it", () => {
    const w = scheduleWindow({ from: "2026-12-08", to: "2026-12-08" }, NOW);
    assert.equal(scheduleGames(ROWS, { team: "Seattle" }, w).length, 0);
  });
  void it("the database window covers both Eastern ends of the asked days", () => {
    const w = scheduleWindow({ from: "2026-12-07", to: "2026-12-07" }, NOW);
    assert.ok(w.utcFrom.getTime() <= Date.parse("2026-12-07T05:00:00Z"));
    assert.ok(w.utcTo.getTime() >= Date.parse("2026-12-08T05:00:00Z"));
  });
  void it("every game carries its Eastern kickoff; a game not yet played has no score", () => {
    const w = scheduleWindow({}, NOW);
    const games = scheduleGames(ROWS, { team: "Seahawks" }, w);
    assert.deepEqual(
      games.map((g) => [g.kickoffEastern, g.homeScore]),
      [
        ["Mon 2026-12-07 20:15 EST", 36],
        ["Sun 2026-12-13 13:00 EST", null],
      ],
    );
  });
  void it("defaults to the season, in Eastern days", () => {
    const w = scheduleWindow({}, NOW);
    assert.deepEqual([w.from, w.to], ["2026-07-31", "2027-02-28"]);
  });
  void it("a malformed date falls back to the season", () => {
    const w = scheduleWindow({ from: "Dec 7", to: "2026-13-45" }, NOW);
    assert.equal(w.from, "2026-07-31");
  });
});
