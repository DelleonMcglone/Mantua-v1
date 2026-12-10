/**
 * Task 115 — the playoff picture from the official seeds: grouped by
 * conference, never re-ranked, with games left and results against the
 * teams in a playoff position now.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { playoffPicture, type StandingInput } from "./playoff-picture.ts";
import { seasonGame, week } from "./fixtures.ts";

const AS_OF = new Date("2026-12-09T12:00:00Z");
const row = (
  teamKey: string,
  seed: number | null,
  wins: number,
  losses: number,
): StandingInput => ({
  teamKey,
  season: "2026",
  seasonType: "regular",
  wins,
  losses,
  ties: 0,
  conferenceRank: seed,
  updatedAt: AS_OF,
});

void describe("playoffPicture", () => {
  const standings = [
    row("nfl:KC", 2, 10, 3),
    row("nfl:BUF", 1, 11, 2),
    row("nfl:DEN", 9, 6, 7),
    row("nfl:SEA", 1, 11, 2),
    row("nfl:KC", 5, 1, 0), // an older season's row is ignored
  ];
  standings[4] = { ...standings[4], season: "2025" };
  const games = [
    seasonGame({ id: "a", at: week(1), home: "nfl:KC", away: "nfl:BUF", score: [20, 17] }),
    seasonGame({ id: "b", at: week(2), home: "nfl:DEN", away: "nfl:KC", score: [20, 17] }),
  ];
  const upcoming = [
    {
      homeKey: "nfl:KC",
      awayKey: "nfl:DEN",
      startsAt: new Date("2026-12-14T18:00:00Z"),
      status: "scheduled",
      seasonType: "regular",
    },
    {
      homeKey: "nfl:BUF",
      awayKey: "nfl:KC",
      startsAt: new Date("2026-12-21T18:00:00Z"),
      status: "scheduled",
      seasonType: "regular",
    },
    {
      homeKey: "nfl:KC",
      awayKey: "nfl:SEA",
      startsAt: new Date("2026-12-01T18:00:00Z"),
      status: "scheduled",
      seasonType: "regular",
    },
  ];

  void it("groups the official seeds by conference in seed order", () => {
    const p = playoffPicture(2026, standings, games, upcoming, Date.parse("2026-12-10T00:00:00Z"));
    assert.equal(p.available, true);
    assert.equal(p.asOf, AS_OF.toISOString());
    assert.deepEqual(
      p.conferences.AFC.map((r) => [r.teamKey, r.seed, r.inPlayoffPosition]),
      [
        ["nfl:BUF", 1, true],
        ["nfl:KC", 2, true],
        ["nfl:DEN", 9, false],
      ],
    );
    assert.deepEqual(
      p.conferences.NFC.map((r) => r.teamKey),
      ["nfl:SEA"],
    );
    assert.equal(p.clinchStatus, "not in the stored feed");
  });

  void it("counts games left after now and those opponents' win rate", () => {
    const p = playoffPicture(2026, standings, games, upcoming, Date.parse("2026-12-10T00:00:00Z"));
    const kc = p.conferences.AFC.find((r) => r.teamKey === "nfl:KC");
    assert.ok(kc);
    // DEN 1-0 and BUF 0-1 over the stored games: 0.5 on average.
    assert.deepEqual(kc.remaining, { games: 2, opponentsWinRate: 0.5 });
    assert.deepEqual(kc.vsPlayoffTeams, { games: 1, wins: 1, losses: 0, ties: 0 });
  });

  void it("says unavailable without standings for the season", () => {
    const p = playoffPicture(2027, standings, games, upcoming, Date.now());
    assert.equal(p.available, false);
    assert.match(p.reason ?? "", /no official standings/);
    assert.deepEqual(p.conferences, { AFC: [], NFC: [] });
  });

  void it("counts a scheduled game stored twice (two providers) once", () => {
    const twin = { ...upcoming[0], startsAt: new Date("2026-12-14T19:00:00Z") };
    const p = playoffPicture(
      2026,
      standings,
      games,
      [...upcoming, twin],
      Date.parse("2026-12-10T00:00:00Z"),
    );
    const kc = p.conferences.AFC.find((r) => r.teamKey === "nfl:KC");
    assert.ok(kc);
    assert.equal(kc.remaining.games, 2);
  });
});
