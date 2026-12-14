import assert from "node:assert/strict";
import { test } from "node:test";
import { auditLeague, knownEnding, type AuditGame, type AuditLeague } from "./audit.ts";

const NOW = Date.parse("2026-12-14T16:30:00Z");
const HOUR = 60 * 60 * 1000;
const league = (over: Partial<AuditLeague> = {}): AuditLeague => ({
  leagueId: "nba",
  seasonStatus: "ACTIVE",
  nextGameAt: new Date(NOW + 3 * HOUR).toISOString(),
  lastUpdated: new Date(NOW - HOUR).toISOString(),
  ...over,
});
let id = 0;
const game = (over: Partial<AuditGame> = {}): AuditGame => ({
  providerEventId: String(++id),
  startsAt: (NOW + 3 * HOUR) / 1000,
  status: "scheduled",
  home: { name: "Home" },
  away: { name: `Away ${String(id)}` },
  ...over,
});
const table = { groups: [{ name: "East", rows: [{ team: "Boston Celtics", rank: 1 }] }] };

void test("a healthy league has nothing to report", () => {
  const games = [
    game(),
    game({ status: "final", startsAt: (NOW - 20 * HOUR) / 1000, homeScore: 100, awayScore: 0 }),
    // On now, and started two hours ago: fine.
    game({ status: "in_progress", startsAt: (NOW - 2 * HOUR) / 1000 }),
    // Called off games are not the audit's business.
    game({ status: "postponed", startsAt: (NOW - 30 * HOUR) / 1000 }),
  ];
  assert.deepEqual(auditLeague(league(), games, table, NOW), []);
  // Between seasons a league needs no next game, and no standings is not a fault.
  assert.deepEqual(
    auditLeague(league({ seasonStatus: "OFFSEASON", nextGameAt: null }), [], null, NOW),
    [],
  );
});

void test("each kind of fault is named", () => {
  const past = (NOW - 20 * HOUR) / 1000;
  const twin = game({ status: "final", startsAt: past, homeScore: 1, awayScore: 0 });
  const found = auditLeague(
    league({
      nextGameAt: new Date(NOW - 10 * HOUR).toISOString(),
      lastUpdated: new Date(NOW - 40 * HOUR).toISOString(),
    }),
    [
      game({ startsAt: past }),
      game({ status: "in_progress", startsAt: past }),
      game({ status: "final", startsAt: past, homeScore: null, awayScore: 3 }),
      twin,
      { ...twin, providerEventId: "other" },
    ],
    { groups: [{ name: "East", rows: [] }] },
    NOW,
  );
  const has = (words: string): boolean => found.some((f) => f.includes(words));
  assert.equal(has("next game"), true);
  assert.equal(has("more than a day ago"), true);
  assert.equal(has("1 past games still scheduled"), true);
  assert.equal(has("1 games still in progress"), true);
  assert.equal(has("1 finals without a score"), true);
  assert.equal(has("1 games listed twice"), true);
  assert.equal(has("empty standings tables: East"), true);
  assert.equal(found.length, 7);
  assert.deepEqual(auditLeague(league({ nextGameAt: null, lastUpdated: null }), [], null, NOW), [
    "in season but no next game is known",
    "never updated",
  ]);
});

void test("the marks on a game follow the page's rules", () => {
  const over = { status: "final", startsAt: (NOW - 20 * HOUR) / 1000, homeScore: 1, awayScore: 0 };
  // Fine: a listing and a change note on a coming game, rankings in range.
  assert.deepEqual(
    auditLeague(
      league(),
      [
        game({ broadcast: "ESPN", scheduleChange: { kind: "rescheduled" } }),
        game({ home: { name: "Home", rank: 1 }, away: { name: "Ranked", rank: 25 } }),
        game(over),
      ],
      table,
      NOW,
    ),
    [],
  );
  const found = auditLeague(
    league(),
    [
      game({ ...over, broadcast: "ESPN" }),
      game({ home: { name: "Home", rank: 0 } }),
      game({ away: { name: "Half", rank: 2.5 } }),
      game({ ...over, scheduleChange: { kind: "rescheduled" } }),
    ],
    table,
    NOW,
  );
  assert.equal(found.length, 3);
  assert.match(found[0] ?? "", /^1 finished games still showing a TV listing: /);
  assert.match(found[1] ?? "", /^2 games with a ranking outside 1 to 25: /);
  assert.match(found[2] ?? "", /^1 games marked as moved that are not still to be played: /);
});

void test("a standings table's rows each name a team once and have a place", () => {
  const rows = (...list: { team?: string; rank?: number }[]) => ({
    groups: [{ name: "East", rows: list }],
  });
  assert.deepEqual(
    auditLeague(league(), [], rows({ team: "A", rank: 1 }, { team: "B", rank: 2 }), NOW),
    [],
  );
  // Two tables may name the same team (a poll and a conference): not a fault.
  assert.deepEqual(
    auditLeague(
      league(),
      [],
      {
        groups: [
          { name: "AP Top 25", rows: [{ team: "A", rank: 1 }] },
          { name: "Big 12", rows: [{ team: "A", rank: 3 }] },
        ],
      },
      NOW,
    ),
    [],
  );
  assert.deepEqual(
    auditLeague(
      league(),
      [],
      rows({ team: "A", rank: 1 }, { team: "A", rank: 2 }, { team: " ", rank: 3 }, { team: "C" }),
      NOW,
    ),
    [
      "East: 1 rows without a team name",
      "East: teams listed twice: A",
      "East: 1 rows without a place",
    ],
  );
});

void test("a season's dates agree with its status", () => {
  const ago = new Date(NOW - 10 * HOUR).toISOString();
  const ahead = new Date(NOW + 30 * 24 * HOUR).toISOString();
  const off = { seasonStatus: "OFFSEASON", nextGameAt: null };
  // Fine: in season before its end, between seasons before its opening, or
  // between seasons with no opening announced.
  assert.deepEqual(auditLeague(league({ seasonEndDate: ahead }), [], null, NOW), []);
  assert.deepEqual(
    auditLeague(league({ ...off, seasonEndDate: ago, nextSeasonStartDate: ahead }), [], null, NOW),
    [],
  );
  assert.deepEqual(auditLeague(league({ ...off, nextSeasonStartDate: null }), [], null, NOW), []);
  for (const seasonStatus of ["ACTIVE", "POSTSEASON"]) {
    assert.deepEqual(auditLeague(league({ seasonStatus, seasonEndDate: ago }), [], null, NOW), [
      `in season but its season end (${ago}) has passed`,
    ]);
  }
  for (const seasonStatus of ["OFFSEASON", "SEASON_BREAK"]) {
    assert.deepEqual(
      auditLeague(league({ ...off, seasonStatus, nextSeasonStartDate: ago }), [], null, NOW),
      [`between seasons but the opening it shows (${ago}) has passed`],
    );
  }
});

void test("only a game being played says where it stands", () => {
  const over = { status: "final", startsAt: (NOW - 20 * HOUR) / 1000, homeScore: 1, awayScore: 0 };
  assert.deepEqual(
    auditLeague(
      league(),
      [game({ status: "in_progress", startsAt: (NOW - HOUR) / 1000, liveDetail: "End of 2nd" })],
      table,
      NOW,
    ),
    [],
  );
  const found = auditLeague(
    league(),
    [game({ ...over, liveDetail: "End of 3rd" }), game({ liveDetail: "Top 1st" })],
    table,
    NOW,
  );
  assert.equal(found.length, 1);
  assert.match(found[0] ?? "", /^2 games not being played that say where a live game stands: /);
});

void test("only a finished game says how it ended", () => {
  const found = auditLeague(league(), [game({ finalDetail: "Final/OT" })], table, NOW);
  assert.equal(found.length, 1);
  assert.match(found[0] ?? "", /^1 games not over that say how they ended: /);
});

void test("the endings the page reads are known; a new form is listed", () => {
  for (const known of [
    "Final/OT",
    "Final/2OT",
    "Final/SO",
    "Final/10",
    "Final/13",
    "FT-Pens",
    "AET",
  ]) {
    assert.equal(knownEnding(known), true, known);
  }
  for (const unknown of ["Final/Forfeit", "Abandoned", "Final - Rain"]) {
    assert.equal(knownEnding(unknown), false, unknown);
  }
  const over = { status: "final", startsAt: (NOW - 20 * HOUR) / 1000, homeScore: 1, awayScore: 0 };
  assert.deepEqual(
    auditLeague(league(), [game({ ...over, finalDetail: "Final/SO" })], table, NOW),
    [],
  );
  const found = auditLeague(
    league(),
    [game({ ...over, finalDetail: "Final/Forfeit" })],
    table,
    NOW,
  );
  assert.equal(found.length, 1);
  assert.match(found[0] ?? "", /^1 finished games with an ending the page does not read: /);
});

void test("only a finished game carries a shootout score", () => {
  const found = auditLeague(league(), [game({ homeShootout: 4, awayShootout: 3 })], table, NOW);
  assert.equal(found.length, 1);
  assert.match(found[0] ?? "", /^1 games not over that carry a shootout score: /);
});

void test("a penalties ending needs both shootout scores, and they must settle a level game", () => {
  const over = { status: "final", startsAt: (NOW - 20 * HOUR) / 1000, homeScore: 2, awayScore: 2 };
  const pens = { ...over, finalDetail: "FT-Pens" };
  assert.deepEqual(
    auditLeague(league(), [game({ ...pens, homeShootout: 4, awayShootout: 3 })], table, NOW),
    [],
  );
  const missing = auditLeague(league(), [game(pens)], table, NOW);
  assert.equal(missing.length, 1);
  assert.match(missing[0] ?? "", /^1 finished games settled on penalties with no shootout score: /);
  // The second leg of a two-legged tie: won on the day, lost on penalties.
  assert.deepEqual(
    auditLeague(
      league(),
      [game({ ...pens, homeScore: 2, awayScore: 1, homeShootout: 4, awayShootout: 5 })],
      table,
      NOW,
    ),
    [],
  );
  for (const bad of [
    { ...pens, homeShootout: 4, awayShootout: 4 },
    { ...pens, homeShootout: 4, awayShootout: -1 },
    { ...pens, homeShootout: 4 },
  ]) {
    const found = auditLeague(league(), [game(bad)], table, NOW);
    assert.ok(
      found.some((f) => f.includes("shootout scores the page would not show as a settled tie")),
      JSON.stringify(bad),
    );
  }
});
