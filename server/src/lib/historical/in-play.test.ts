import assert from "node:assert/strict";
import { test } from "node:test";

import { IN_PLAY_WINDOWS, inPlaySeasons } from "./in-play.ts";
import { TEAM_BOX_DATASETS } from "./team-box.ts";

const at = (iso: string) => inPlaySeasons(new Date(`${iso}T12:00:00Z`));
const leagues = (iso: string) => at(iso).map((s) => s.league);

test("in-play seasons on 2026-12-16 match the hand refresh, plus MLB's trailing month", () => {
  assert.deepEqual(at("2026-12-16"), [
    { league: "nba", season: 2027 },
    { league: "nhl", season: 2027 },
    { league: "ncaam", season: 2027 },
    { league: "ncaaw", season: 2027 },
    { league: "nfl", season: 2026 },
    { league: "ncaaf", season: 2026 },
    { league: "mlb", season: 2026 },
    { league: "epl", season: 2026 },
    { league: "laliga", season: 2026 },
    { league: "bundesliga", season: 2026 },
    { league: "seriea", season: 2026 },
    { league: "ligue1", season: 2026 },
  ]);
});

test("a season carries across the new year", () => {
  const feb = at("2027-02-10");
  for (const s of [
    { league: "nba", season: 2027 },
    { league: "nfl", season: 2026 },
    { league: "ncaaf", season: 2026 },
    { league: "epl", season: 2026 },
  ])
    assert.ok(
      feb.some((f) => f.league === s.league && f.season === s.season),
      s.league,
    );
  assert.ok(!leagues("2027-02-10").includes("mlb"));
});

test("leagues between seasons are dropped", () => {
  const sep = leagues("2027-09-01");
  assert.ok(!sep.includes("nba"));
  assert.ok(!sep.includes("ncaam"));
  assert.ok(sep.includes("wnba"));
  assert.ok(sep.includes("nfl"));
});

test("every in-play league is one the ingest script knows", () => {
  for (const league of Object.keys(IN_PLAY_WINDOWS))
    assert.ok(Object.keys(TEAM_BOX_DATASETS).includes(league), league);
});
