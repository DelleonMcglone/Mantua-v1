import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  eloRatings,
  NFL_TEAMS,
  splitSeason,
  winProbability,
  type ScheduleRow,
} from "./playoff-sim-input.ts";
import { simulatePlayoffs, type SimResult } from "./playoff-sim.ts";

const DIR = join(import.meta.dirname, "fixtures");
/** nflverse code → Mantua team key, where they differ. */
const KEY: Readonly<Record<string, string>> = { JAX: "JAC" };
/** ESPN code → Mantua team key, where they differ. */
const ESPN_KEY: Readonly<Record<string, string>> = { JAX: "JAC", LAR: "LA", WSH: "WAS" };

function rows(file: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(join(DIR, file), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  return lines.map((line) => {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

const key = (code: string) => `nfl:${KEY[code] ?? code}`;

/** The fixture's games in the shape of stored `canonical_games` rows. */
function schedule(season: number): ScheduleRow[] {
  return rows("nfl-regular-season-games-2020-2025.csv")
    .filter((g) => Number(g["season"]) === season)
    .map((g) => ({
      gameId: g["game_id"],
      season,
      week: Number(g["week"]),
      seasonType: "REG",
      homeTeamKey: key(g["home_team"]),
      awayTeamKey: key(g["away_team"]),
      kickoffMs: Date.parse(`${g["gameday"]}T18:00:00Z`),
      neutral: g["location"] === "Neutral",
      homeScore: Number(g["home_score"]),
      awayScore: Number(g["away_score"]),
    }));
}

const official = (season: number) =>
  new Map(
    rows("nfl-official-seeds-2020-2025.espn.csv")
      .filter((r) => Number(r["season"]) === season)
      .map((r) => [`nfl:${ESPN_KEY[r["team"]] ?? r["team"]}`, Number(r["seed"])]),
  );

const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);

function run(season: number, throughWeek: number | undefined, sims: number, seed = 7): SimResult {
  const sched = schedule(season);
  const split = splitSeason(sched, throughWeek);
  return simulatePlayoffs({
    teams: NFL_TEAMS,
    played: split.played,
    remaining: split.remaining,
    prob: winProbability("elo", eloRatings(sched, schedule(season - 1), throughWeek)),
    sims,
    seed,
  });
}

void test("Mantua's team keys and divisions cover the stored schedule", () => {
  assert.equal(NFL_TEAMS.length, 32);
  const keys = new Set(NFL_TEAMS.map((t) => t.id));
  for (const g of schedule(2025)) assert.ok(keys.has(g.homeTeamKey) && keys.has(g.awayTeamKey));
  assert.deepEqual([...new Set(NFL_TEAMS.map((t) => t.conference))].sort(), ["AFC", "NFC"]);
});

void test("a finished season has nothing to simulate and gives the official seeds", () => {
  for (const season of [2023, 2025]) {
    const r = run(season, undefined, 50);
    const seeds = official(season);
    assert.equal(r.remainingGames, 0);
    assert.equal(r.scoreDependentSims, 0);
    for (const t of r.teams) {
      const seed = seeds.get(t.id);
      assert.ok(seed, t.id);
      assert.equal(t.playoffs, seed <= 7 ? 1 : 0, `${String(season)} ${t.id}`);
      assert.equal(t.topSeed, seed === 1 ? 1 : 0);
      if (seed <= 7) assert.equal(t.seeds[seed - 1], 1);
      assert.equal(t.meanWins, t.wins);
    }
  }
});

void test("probabilities add up: seven playoff teams and one title a conference, one champion", () => {
  const r = run(2025, 10, 400);
  assert.ok(r.remainingGames > 100);
  assert.equal(r.playedGames + r.remainingGames, 272);
  for (const conference of ["AFC", "NFC"]) {
    const c = r.teams.filter((t) => t.conference === conference);
    assert.ok(Math.abs(sum(c.map((t) => t.playoffs)) - 7) < 1e-9);
    assert.ok(Math.abs(sum(c.map((t) => t.topSeed)) - 1) < 1e-9);
    assert.ok(Math.abs(sum(c.map((t) => t.conferenceTitle)) - 1) < 1e-9);
    for (let s = 0; s < 7; s += 1) assert.ok(Math.abs(sum(c.map((t) => t.seeds[s])) - 1) < 1e-9);
  }
  for (const division of new Set(r.teams.map((t) => t.division))) {
    const d = r.teams.filter((t) => t.division === division);
    assert.ok(Math.abs(sum(d.map((t) => t.divisionTitle)) - 1) < 1e-9);
  }
  assert.ok(Math.abs(sum(r.teams.map((t) => t.championship)) - 1) < 1e-9);
  for (const t of r.teams) {
    assert.ok(Math.abs(sum(t.seeds) - t.playoffs) < 1e-9);
    assert.ok(t.topSeed <= t.divisionTitle + 1e-9 && t.divisionTitle <= t.playoffs + 1e-9);
    assert.ok(t.championship <= t.conferenceTitle + 1e-9 && t.conferenceTitle <= t.playoffs + 1e-9);
    assert.ok(t.meanWins >= t.wins && t.meanWins <= 17);
  }
});

void test("the same seed gives the same result; another seed does not", () => {
  const a = run(2025, 12, 200, 1);
  assert.deepEqual(a, run(2025, 12, 200, 1));
  assert.notDeepEqual(a, run(2025, 12, 200, 2));
});

void test("looking back: odds from week 16 are closer to what happened than odds from week 6", () => {
  const seeds = official(2025);
  const brier = (r: SimResult) =>
    sum(r.teams.map((t) => (t.playoffs - ((seeds.get(t.id) ?? 99) <= 7 ? 1 : 0)) ** 2)) / 32;
  const early = brier(run(2025, 6, 600));
  const late = brier(run(2025, 16, 600));
  assert.ok(late < early, `week 16 ${String(late)} should beat week 6 ${String(early)}`);
});

void test("with the host certain to win, the first seed always takes the conference", () => {
  const sched = schedule(2024);
  const split = splitSeason(sched);
  const r = simulatePlayoffs({
    teams: NFL_TEAMS,
    played: split.played,
    remaining: split.remaining,
    prob: () => 1,
    sims: 20,
    seed: 3,
  });
  const seeds = official(2024);
  for (const t of r.teams) assert.equal(t.conferenceTitle, seeds.get(t.id) === 1 ? 1 : 0, t.id);
  assert.equal(sum(r.teams.map((t) => t.championship)), 1);
});

void test("splitSeason: later weeks become unplayed, and only the regular season counts", () => {
  const sched = schedule(2025);
  const all = splitSeason(sched);
  assert.equal(all.played.length, 272);
  assert.equal(all.lastPlayedWeek, 18);
  const part = splitSeason(sched, 9);
  assert.equal(part.played.length + part.remaining.length, 272);
  assert.equal(part.lastPlayedWeek, 9);
  assert.ok(part.remaining.length > 0);
  const withOthers = splitSeason([
    ...sched,
    { ...sched[0], gameId: "pre", seasonType: "PRE" },
    { ...sched[0], gameId: "post", seasonType: "POST" },
    { ...sched[0], gameId: "unplayed", homeScore: null, awayScore: null },
  ]);
  assert.equal(withOthers.played.length, 272);
  assert.equal(withOthers.remaining.length, 1);
  assert.throws(() => splitSeason([{ ...sched[0], homeTeamKey: "nfl:XXX" }]), /unknown team/);
});

void test("win probability: even is a coin flip; Elo gives the home side an edge only at home", () => {
  assert.equal(winProbability("even")("nfl:KC", "nfl:BUF", false), 0.5);
  const ratings = eloRatings(schedule(2025), schedule(2024));
  assert.equal(ratings.size, 32);
  const p = winProbability("elo", ratings);
  const home = p("nfl:KC", "nfl:BUF", false);
  const neutral = p("nfl:KC", "nfl:BUF", true);
  assert.ok(home > neutral);
  assert.ok(Math.abs(neutral + p("nfl:BUF", "nfl:KC", true) - 1) < 1e-12);
  assert.throws(() => winProbability("elo"), /needs ratings/);
  // no finished games and no previous season: everyone starts level
  const blank = eloRatings(schedule(2025).map((g) => ({ ...g, homeScore: null, awayScore: null })));
  assert.equal(new Set(blank.values()).size, 1);
});

void test("rejects a bad simulation count or probability", () => {
  const split = splitSeason(schedule(2025), 10);
  const base = { teams: NFL_TEAMS, played: split.played, remaining: split.remaining, seed: 1 };
  assert.throws(() => simulatePlayoffs({ ...base, prob: () => 0.5, sims: 0 }), /positive integer/);
  assert.throws(() => simulatePlayoffs({ ...base, prob: () => 1.2, sims: 1 }), /not in \[0, 1\]/);
});
