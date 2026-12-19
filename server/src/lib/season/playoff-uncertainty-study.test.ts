import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { seededRandom } from "../calibration/random.ts";
import { nflStandings } from "./nfl-tiebreak.ts";
import {
  eloRatings,
  NFL_TEAMS,
  splitSeason,
  winProbability,
  type ScheduleRow,
} from "./playoff-sim-input.ts";
import { simulatePlayoffs } from "./playoff-sim.ts";
import {
  analyseTest,
  buildTest,
  chooseSigma,
  FROZEN_SIGMA,
  holm,
  SIGMA_GRID,
  sigmaGrid,
  simulateCheckpoint,
  standardNormal,
  uncertainProb,
  type TestForecast,
  type UModel,
} from "./playoff-uncertainty-study.ts";

/**
 * What these tests may compute: made-up forecasts; the 2020 season, which
 * no stage scores; and one checkpoint EXP-040 has already published (to
 * prove the simulation still reproduces it). No test computes a Stage 1
 * grid value or touches a 2011–2019 game.
 */

const ROOT = join(import.meta.dirname, "../../../..");

function fixture(): Map<number, ScheduleRow[]> {
  const [head, ...lines] = readFileSync(
    join(import.meta.dirname, "fixtures/nfl-regular-season-games-2020-2025.csv"),
    "utf8",
  )
    .trim()
    .split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  const out = new Map<number, ScheduleRow[]>();
  for (const line of lines) {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    const g = Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
    const season = Number(g["season"]);
    const key = (t: string) => `nfl:${t === "JAX" ? "JAC" : t}`;
    const row: ScheduleRow = {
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
    };
    const list = out.get(season);
    if (list) list.push(row);
    else out.set(season, [row]);
  }
  return out;
}

const games = fixture();
const season2020 = games.get(2020) ?? [];

void test("standardNormal: mean 0, spread 1, the same for the same seed", () => {
  const rnd = seededRandom(7);
  const zs = Array.from({ length: 40_000 }, () => standardNormal(rnd));
  const m = zs.reduce((s, z) => s + z, 0) / zs.length;
  const sd = Math.sqrt(zs.reduce((s, z) => s + (z - m) ** 2, 0) / zs.length);
  assert.ok(Math.abs(m) < 0.02);
  assert.ok(Math.abs(sd - 1) < 0.02);
  assert.ok(zs.every((z) => Number.isFinite(z)));
  const again = seededRandom(7);
  assert.equal(standardNormal(again), zs[0]);
});

void test("uncertainProb: sigma 0 is the fixed model; a spread differs by season and repeats by seed", () => {
  const ratings = eloRatings(season2020, [], 9);
  const fixed = winProbability("elo", ratings);
  const zero = uncertainProb(ratings, 0, 1)(0);
  assert.equal(zero("nfl:BUF", "nfl:NE", false), fixed("nfl:BUF", "nfl:NE", false));
  const a = uncertainProb(ratings, 100, 5);
  const b = uncertainProb(ratings, 100, 5);
  const a0 = a(0)("nfl:BUF", "nfl:NE", false);
  const a1 = a(1)("nfl:BUF", "nfl:NE", false);
  assert.notEqual(a0, a1);
  assert.equal(b(0)("nfl:BUF", "nfl:NE", false), a0);
  assert.throws(() => uncertainProb(ratings, -1, 1));
});

void test("the per-season hook with sigma 0 leaves the simulation unchanged", () => {
  const split = splitSeason(season2020, 9);
  const ratings = eloRatings(season2020, [], 9);
  const input = {
    teams: NFL_TEAMS,
    played: split.played,
    remaining: split.remaining,
    prob: winProbability("elo", ratings),
    sims: 300,
    seed: 11,
  };
  const plain = simulatePlayoffs(input);
  const hooked = simulatePlayoffs({ ...input, seasonProb: uncertainProb(ratings, 0, 99) });
  assert.deepEqual(hooked, plain);
});

void test("the fixed-rating simulation still reproduces EXP-040's stored forecasts exactly", () => {
  const stored = JSON.parse(
    readFileSync(join(ROOT, "docs/experiments/exp-040-artifacts/exp-040-result.json"), "utf8"),
  ) as {
    config: { seed: number; sims: number };
    forecasts: { season: number; week: number; team: string; elo: { playoffs: number } }[];
  };
  const want = new Map(
    stored.forecasts
      .filter((f) => f.season === 2021 && f.week === 15)
      .map((f) => [f.team, f.elo.playoffs]),
  );
  assert.equal(want.size, 32);
  const rows = games.get(2021) ?? [];
  const cfg = { seed: stored.config.seed, sims: stored.config.sims };
  for (const [model, sigma] of [
    ["elo", 0],
    ["eloU", 0],
  ] as [UModel, number][]) {
    const sim = simulateCheckpoint(rows, season2020, 15, model, sigma, cfg);
    for (const t of sim.teams) assert.equal(t.playoffs, want.get(t.id), `${model} ${t.id}`);
  }
});

void test("a spread pulls the odds toward the middle (2020, not a scored season)", () => {
  const spreadOf = (sigma: number) =>
    simulateCheckpoint(season2020, [], 12, "eloU", sigma, { sims: 1500 }).teams.reduce(
      (s, t) => s + t.playoffs * (1 - t.playoffs),
      0,
    );
  assert.ok(spreadOf(200) > spreadOf(0));
});

void test("chooseSigma: lowest Brier, a tie within 0.0001 to the smaller sigma", () => {
  assert.equal(
    chooseSigma([
      { sigma: 0, brier: 0.14 },
      { sigma: 50, brier: 0.13 },
      { sigma: 100, brier: 0.131 },
    ]),
    50,
  );
  assert.equal(
    chooseSigma([
      { sigma: 0, brier: 0.14 },
      { sigma: 50, brier: 0.13005 },
      { sigma: 100, brier: 0.13 },
    ]),
    50,
  );
  assert.equal(
    chooseSigma([
      { sigma: 0, brier: 0.13 },
      { sigma: 50, brier: 0.13 },
    ]),
    0,
  );
  assert.deepEqual(SIGMA_GRID, [0, 25, 50, 75, 100, 125, 150, 200]);
});

void test("sigmaGrid: one row per sigma, each over every team and checkpoint (2020)", () => {
  const g = sigmaGrid(games, { seasons: [2020], weeks: [6, 12], grid: [0, 100], sims: 200 });
  assert.deepEqual(
    g.rows.map((r) => [r.sigma, r.n]),
    [
      [0, 64],
      [100, 64],
    ],
  );
  assert.ok(g.rows.every((r) => r.brier > 0 && r.brier < 0.3 && r.byWeek.length === 2));
  assert.equal(g.stop, g.chosen === 0);
});

void test("holm: step-down adjustment in the input order", () => {
  assert.deepEqual(holm([0.01, 0.04]), [0.02, 0.04]);
  assert.deepEqual(holm([0.04, 0.01]), [0.04, 0.02]);
  assert.deepEqual(holm([0.03, 0.04]), [0.06, 0.06]);
  assert.deepEqual(holm([0.6, 0.7]), [1, 1]);
});

/** 1,440 forecasts in 18 clusters: a 20% group and an 80% group, the hit rate varying a little by cluster. */
function fake(p: Record<UModel, [number, number]>): TestForecast[] {
  const out: TestForecast[] = [];
  for (let c = 0; c < 18; c += 1) {
    const season = 2011 + (c % 9);
    const conference = c < 9 ? "AFC" : "NFC";
    const add = (group: 0 | 1, n: number, yes: number) => {
      for (let j = 0; j < n; j += 1) {
        const y = j < yes ? 1 : 0;
        const of = (m: UModel) => ({
          playoffs: p[m][group],
          division: p[m][group],
          topSeed: p[m][group],
        });
        out.push({
          season,
          week: 9,
          team: `t${String(out.length)}`,
          conference,
          cluster: `${String(season)}:${conference}`,
          p: { eloU: of("eloU"), elo: of("elo"), even: of("even") },
          outcome: { playoffs: y, division: y, topSeed: y },
        });
      }
    };
    add(0, 40, 6 + ((c * 3) % 5));
    add(1, 40, 30 + ((c * 2) % 5));
  }
  return out;
}

void test("analyseTest: better than both and calibrated is 'supported, and useful beyond the schedule'", () => {
  const a = analyseTest(fake({ eloU: [0.2, 0.8], elo: [0.02, 0.98], even: [0.5, 0.5] }), 600);
  assert.equal(a.h1.verdict, "better");
  assert.equal(a.h2.verdict, "better");
  assert.equal(a.h1.seasonsBelowZero, 9);
  assert.ok(a.h1.adjustedP >= a.h1.diff.p);
  assert.equal(a.calibration.eloU.verdict, "calibrated within what this sample can show");
  assert.equal(a.calibration.elo.verdict, "overconfident");
  assert.equal(a.reading, "supported, and useful beyond the schedule");
  assert.equal(a.overall.playoffs.n, 1440);
});

void test("analyseTest: better than the fixed model but still too extreme is 'improved, still miscalibrated'", () => {
  const a = analyseTest(fake({ eloU: [0.1, 0.9], elo: [0.01, 0.99], even: [0.5, 0.5] }), 600);
  assert.equal(a.h1.verdict, "better");
  assert.equal(a.calibration.eloU.verdict, "overconfident");
  assert.equal(a.reading, "improved, still miscalibrated");
});

void test("analyseTest: no difference is 'not supported'; a gain in too few seasons is not 'better'", () => {
  const same = analyseTest(fake({ eloU: [0.2, 0.8], elo: [0.2, 0.8], even: [0.5, 0.5] }), 400);
  assert.equal(same.h1.verdict, "inconclusive");
  assert.equal(same.reading, "not supported");
  const few = analyseTest(fake({ eloU: [0.2, 0.8], elo: [0.02, 0.98], even: [0.5, 0.5] }), 400, 10);
  assert.equal(few.h1.verdict, "inconclusive");
  assert.equal(few.reading, "not supported");
});

void test("buildTest: seed-1-to-6 forecasts against the actual field, with the engine check (2020)", () => {
  const final = nflStandings(NFL_TEAMS, splitSeason(season2020).played);
  const field = new Set(final.filter((s) => s.conferenceRank <= 6).map((s) => s.id));
  const cfg = { seasons: [2020], weeks: [12], sims: 300 };
  const b = buildTest(games, new Map([[2020, field]]), 100, cfg);
  assert.equal(b.forecasts.length, 32);
  assert.deepEqual(b.engine, [{ season: 2020, agrees: true, engineOnly: [], actualOnly: [] }]);
  assert.equal(b.forecasts.filter((f) => f.outcome.playoffs === 1).length, 12);
  for (const f of b.forecasts) {
    for (const m of ["eloU", "elo", "even"] as const) {
      assert.ok(f.p[m].playoffs >= 0 && f.p[m].playoffs <= 1);
    }
  }
  // six seeds a conference: the forecasts of a conference sum to six
  for (const conference of ["AFC", "NFC"]) {
    const sum = b.forecasts
      .filter((f) => f.conference === conference)
      .reduce((s, f) => s + f.p.eloU.playoffs, 0);
    assert.ok(Math.abs(sum - 6) < 1e-9);
  }
  // a different field is reported, and a field of the wrong size refused
  const [drop] = [...field];
  const other = final.find((s) => !field.has(s.id));
  assert.ok(other);
  const swapped = new Set([...field].filter((id) => id !== drop).concat(other.id));
  const c = buildTest(games, new Map([[2020, swapped]]), 100, cfg);
  assert.deepEqual(c.engine[0], {
    season: 2020,
    agrees: false,
    engineOnly: [drop],
    actualOnly: [other.id],
  });
  assert.throws(() => buildTest(games, new Map([[2020, new Set([drop])]]), 100, cfg));
});

void test("sigma is frozen at the value Stage 1 chose, from the committed grid by the registered rule", () => {
  const stored = JSON.parse(
    readFileSync(join(ROOT, "docs/experiments/exp-041-artifacts/exp-041-stage1-grid.json"), "utf8"),
  ) as { grid: { rows: { sigma: number; brier: number }[]; chosen: number; stop: boolean } };
  assert.deepEqual(
    stored.grid.rows.map((r) => r.sigma),
    [...SIGMA_GRID],
  );
  assert.equal(chooseSigma(stored.grid.rows), stored.grid.chosen);
  assert.equal(stored.grid.stop, false);
  assert.equal(FROZEN_SIGMA, stored.grid.chosen);
  assert.equal(FROZEN_SIGMA, 150);
});
