import assert from "node:assert/strict";
import { test } from "node:test";

import { EVALUATION_SOURCES } from "../team-strength/shadow-report.ts";
import { isShadowSource, userFacing } from "../../lifecycle/isolation.ts";
import { type EloFinal, LEAGUE_ELO_PARAMS, rateLeague, scheduleEloVersion } from "./model.ts";
import {
  SCHEDULE_SHADOW_SOURCE,
  type ShadowGame,
  planLeagueShadow,
  shadowCheckpoint,
  shadowLeagues,
} from "./shadow.ts";

const NOW = new Date("2026-12-15T18:00:00Z");
const nowS = NOW.getTime() / 1000;
const DAY = 86_400;

function finals(a: string, b: string, n: number): EloFinal[] {
  return Array.from({ length: n }, (_, i) => ({
    home: i % 2 ? a : b,
    away: i % 2 ? b : a,
    homeScore: i % 2 ? 110 : 100,
    awayScore: i % 2 ? 100 : 108,
    startsAt: nowS - (n - i) * DAY,
    neutral: false,
  }));
}

const game = (over: Partial<ShadowGame> = {}): ShadowGame => ({
  providerEventId: "g1",
  startsAt: nowS + 5 * 3600,
  home: "nba:DEN",
  away: "nba:POR",
  homeName: "Denver Nuggets",
  awayName: "Portland Trail Blazers",
  neutral: false,
  lineHomeBps: 7_800,
  lineDrawBps: null,
  ...over,
});

void test("checkpoints are the NFL shadow's: inside 24 h, then inside 1 h", () => {
  assert.equal(shadowCheckpoint(30), null);
  assert.equal(shadowCheckpoint(24), "t24");
  assert.equal(shadowCheckpoint(1), "t1");
  assert.equal(shadowCheckpoint(0), null);
});

void test("every league but the NFL is covered", () => {
  const ids: string[] = shadowLeagues().map((l) => l.league.leagueId);
  assert.equal(ids.includes("nfl"), false);
  for (const id of ["nba", "nhl", "mlb", "ncaam", "epl", "ucl"]) assert.ok(ids.includes(id), id);
});

void test("a two-way game writes home and away rows with the book as reference", () => {
  const p = LEAGUE_ELO_PARAMS.nba;
  const ratings = rateLeague(finals("nba:DEN", "nba:POR", 12), p);
  const rows = planLeagueShadow("nba", p, [game()], ratings, new Map(), NOW);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((r) => r.outcomeIndex),
    [0, 1],
  );
  assert.equal((rows[0]?.agentProbabilityBps ?? 0) + (rows[1]?.agentProbabilityBps ?? 0), 10_000);
  assert.equal(rows[0]?.referenceBookBps, 7_800);
  assert.equal(rows[1]?.referenceBookBps, 2_200);
  for (const r of rows) {
    assert.equal(r.source, SCHEDULE_SHADOW_SOURCE);
    assert.equal(r.action, "no_trade");
    assert.equal(r.modelVersion, scheduleEloVersion("nba", p));
    assert.equal((r.inputsSnapshot as { checkpoint: string }).checkpoint, "t24");
  }
});

void test("soccer adds the Draw row; the three add up", () => {
  const p = LEAGUE_ELO_PARAMS.epl;
  const ratings = rateLeague(finals("epl:1", "epl:2", 10), p);
  const rows = planLeagueShadow(
    "epl",
    p,
    [game({ home: "epl:1", away: "epl:2", lineHomeBps: 4_500, lineDrawBps: 2_700 })],
    ratings,
    new Map(),
    NOW,
  );
  assert.deepEqual(
    rows.map((r) => r.outcomeIndex),
    [0, 1, 2],
  );
  assert.equal(
    rows.reduce((s, r) => s + r.agentProbabilityBps, 0),
    10_000,
  );
  assert.equal(rows[2]?.outcomeLabel, "Draw");
  assert.equal(rows[2]?.referenceBookBps, 2_700);
});

void test("nothing for a checkpoint on file, a side with too few games, or a game too far off", () => {
  const p = LEAGUE_ELO_PARAMS.nba;
  const ratings = rateLeague(finals("nba:DEN", "nba:POR", 12), p);
  const done = new Map([["g1", new Set(["t24" as const])]]);
  assert.equal(planLeagueShadow("nba", p, [game()], ratings, done, NOW).length, 0);
  assert.equal(
    planLeagueShadow("nba", p, [game({ away: "nba:NEW" })], ratings, new Map(), NOW).length,
    0,
  );
  assert.equal(
    planLeagueShadow("nba", p, [game({ startsAt: nowS + 30 * 3600 })], ratings, new Map(), NOW)
      .length,
    0,
  );
  // The 1 h checkpoint is its own row even after the 24 h one.
  const late = planLeagueShadow("nba", p, [game({ startsAt: nowS + 1800 })], ratings, done, NOW);
  assert.equal(late.length, 2);
});

void test("shadow rows are evaluation only and never reach a user-facing reader", () => {
  assert.ok(EVALUATION_SOURCES.has(SCHEDULE_SHADOW_SOURCE));
  assert.ok(isShadowSource(SCHEDULE_SHADOW_SOURCE));
  assert.deepEqual(userFacing([{ source: SCHEDULE_SHADOW_SOURCE }, { source: "research" }]), [
    { source: "research" },
  ]);
});
