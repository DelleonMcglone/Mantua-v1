import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseEspnPlays, parseEspnTeamTotals } from "./espn-plays.ts";
import { planGamePlayRows } from "./ingest.ts";
import { ProviderShapeError } from "./provider.ts";

/**
 * Fixture only, cut down from a live summary payload (2026-12-03): the
 * fields the parser reads, in the shape ESPN serves them. No network.
 */
function play(
  sequenceNumber: string,
  type: string,
  clock: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `4018${sequenceNumber}`,
    sequenceNumber,
    type: { id: "5", text: type },
    text: ` ${type} at ${clock}. `,
    awayScore: 0,
    homeScore: 0,
    period: { number: 1 },
    clock: { displayValue: clock },
    scoringPlay: false,
    wallclock: "2026-12-04T01:17:30Z",
    ...extra,
  };
}

const KICKOFF = play("4100", "Kickoff", "15:00", {
  statYardage: 26,
  start: { down: 0, distance: 0, yardLine: 35, yardsToEndzone: 65, team: { id: "14" } },
  end: { down: 1, distance: 10, yardsToEndzone: 71, possessionText: "KC 29", team: { id: "12" } },
});
const PASS = play("6400", "Pass Reception", "14:53", {
  statYardage: 18,
  start: {
    down: 1,
    distance: 10,
    yardsToEndzone: 71,
    possessionText: "KC 29",
    team: { id: "12" },
  },
  end: { down: 1, distance: 10, yardsToEndzone: 53, possessionText: "KC 47", team: { id: "12" } },
});
const PICK = play("9400", "Pass Interception Return", "13:05", {
  statYardage: 3,
  isTurnover: true,
  homeScore: 7,
  scoringPlay: true,
  start: { down: 3, distance: 4, yardsToEndzone: 40, possessionText: "LAR 40", team: { id: "12" } },
  end: { down: 1, distance: 10, yardsToEndzone: 60, team: { id: "14" } },
});
const RUSH = play("21600", "Rush", "13:00", {
  statYardage: 9,
  start: { down: 1, distance: 10, yardsToEndzone: 80, possessionText: "LA 20", team: { id: "14" } },
  end: { down: 2, distance: 1, yardsToEndzone: 71, team: { id: "14" } },
});

function summary(drives: unknown): Record<string, unknown> {
  return {
    header: {
      id: "401873096",
      competitions: [
        {
          competitors: [
            { homeAway: "home", team: { id: "14", abbreviation: "LAR" } },
            { homeAway: "away", team: { id: "12", abbreviation: "KC" } },
          ],
        },
      ],
    },
    ...(drives === undefined ? {} : { drives }),
  };
}

void describe("parseEspnPlays", () => {
  void it("reads every play of every drive, keyed to the canonical team", () => {
    const plays = parseEspnPlays(
      summary({
        previous: [{ id: "d1", plays: [KICKOFF, PASS, PICK] }],
        current: { id: "d2", plays: [RUSH] },
      }),
      "nfl",
    );
    assert.deepEqual(
      plays.map((p) => p.sequence),
      [4100, 6400, 9400, 21600],
    );

    const pass = plays.at(1);
    assert.ok(pass);
    assert.equal(pass.period, 1);
    assert.equal(pass.clock, "14:53");
    assert.equal(pass.playType, "Pass Reception");
    assert.equal(pass.description, "Pass Reception at 14:53.");
    assert.equal(pass.teamKey, "nfl:KC");
    assert.deepEqual(pass.detail, {
      possessionAfter: "nfl:KC",
      wallClock: "2026-12-04T01:17:30Z",
      driveId: "d1",
      down: 1,
      distance: 10,
      yardsToEndzone: 71,
      fieldPosition: "KC 29",
      yards: 18,
    });

    // ESPN says LAR where the stored rows say LA (team-alias.ts).
    assert.equal(plays.at(3)?.teamKey, "nfl:LA");
    // The ball changes hands on the interception, and the score moves.
    const pick = plays.at(2);
    assert.ok(pick);
    const pickDetail = pick.detail ?? {};
    assert.equal(pickDetail["possessionAfter"], "nfl:LA");
    assert.equal(pickDetail["turnover"], true);
    assert.equal(pick.scoringPlay, true);
    assert.deepEqual([pick.homeScore, pick.awayScore], [7, 0]);
  });

  void it("gives a kickoff no down, distance or field position", () => {
    const kickoff = parseEspnPlays(
      summary({ previous: [{ id: "d1", plays: [KICKOFF] }] }),
      "nfl",
    ).at(0);
    assert.ok(kickoff);
    assert.equal(kickoff.teamKey, "nfl:LA");
    assert.deepEqual(kickoff.detail, {
      possessionAfter: "nfl:KC",
      wallClock: "2026-12-04T01:17:30Z",
      driveId: "d1",
      yards: 26,
    });
  });

  void it("plans the drive in progress once though ESPN lists it twice", () => {
    const plays = parseEspnPlays(
      summary({
        previous: [
          { id: "d1", plays: [KICKOFF, PASS] },
          { id: "d2", plays: [RUSH] },
        ],
        current: { id: "d2", plays: [RUSH] },
      }),
      "nfl",
    );
    assert.equal(plays.length, 4);
    const rows = planGamePlayRows("event-1", "espn", plays);
    assert.deepEqual(
      rows.map((r) => r.sequence),
      [4100, 6400, 21600],
    );
  });

  void it("skips a play without a numeric sequence and truncates a long type", () => {
    const plays = parseEspnPlays(
      summary({
        previous: [
          {
            id: "d1",
            plays: [
              { ...PASS, sequenceNumber: undefined },
              "not a play",
              play("700", "Blocked Field Goal Return Touchdown Extra", "1:00"),
            ],
          },
        ],
      }),
      "nfl",
    );
    assert.equal(plays.length, 1);
    assert.equal(plays.at(0)?.playType?.length, 32);
  });

  void it("is empty before kickoff and refuses a payload that is not a summary", () => {
    assert.deepEqual(parseEspnPlays(summary(undefined), "nfl"), []);
    assert.throws(() => parseEspnPlays({ events: [] }, "nfl"), ProviderShapeError);
    assert.throws(() => parseEspnPlays(null, "nfl"), ProviderShapeError);
  });
});

void describe("parseEspnTeamTotals", () => {
  const line = (name: string, displayValue: unknown) => ({ name, displayValue, label: name });

  void it("reads both teams' lines by home and away, as displayed", () => {
    const totals = parseEspnTeamTotals({
      boxscore: {
        teams: [
          {
            homeAway: "away",
            team: { id: "12", abbreviation: "KC" },
            statistics: [
              line("firstDowns", "5"),
              line("thirdDownEff", "1-3"),
              line("possessionTime", " 7:01"),
            ],
          },
          {
            homeAway: "home",
            team: { id: "14", abbreviation: "LAR" },
            statistics: [line("firstDowns", "5"), line("possessionTime", " 7:59")],
          },
        ],
      },
    });
    assert.deepEqual(totals, {
      away: { firstDowns: "5", thirdDownEff: "1-3", possessionTime: "7:01" },
      home: { firstDowns: "5", possessionTime: "7:59" },
    });
  });

  void it("drops lines that are not short text and sides it cannot place", () => {
    const totals = parseEspnTeamTotals({
      boxscore: {
        teams: [
          {
            homeAway: "home",
            statistics: [
              line("firstDowns", 5),
              line("totalYards", ""),
              line("x".repeat(40), "1"),
              line("turnovers", "y".repeat(40)),
              "not a line",
              line("rushingYards", "29"),
            ],
          },
          { homeAway: "neutral", statistics: [line("firstDowns", "9")] },
        ],
      },
    });
    assert.deepEqual(totals, { home: { rushingYards: "29" }, away: {} });
  });

  void it("is null before a game has a box score", () => {
    assert.equal(parseEspnTeamTotals({ header: {} }), null);
    assert.equal(parseEspnTeamTotals({ boxscore: { teams: [] } }), null);
    assert.equal(
      parseEspnTeamTotals({ boxscore: { teams: [{ homeAway: "home", statistics: [] }] } }),
      null,
    );
    assert.equal(parseEspnTeamTotals(null), null);
  });
});
