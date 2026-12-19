import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  analyse,
  logisticFit,
  buildForecasts,
  calibration,
  clusteredMean,
  primaryTest,
  scores,
  type Forecast,
} from "./playoff-odds-study.ts";
import type { ScheduleRow } from "./playoff-sim-input.ts";

/**
 * These tests use made-up forecasts, and the 2020 season for the builder.
 * 2020 only seeds ratings in EXP-040 and is not a scored season, so no
 * test here computes any number the experiment reports.
 */

function fake(
  n: number,
  elo: (i: number, y: number) => number,
  even: (i: number, y: number) => number,
  seasons = 5,
): Forecast[] {
  return Array.from({ length: n }, (_, i) => {
    const y = i % 16 < 7 ? 1 : 0;
    const season = 2021 + (i % seasons);
    const conference = i % 2 ? "AFC" : "NFC";
    const both = (f: (i: number, y: number) => number) => {
      const p = f(i, y);
      return { playoffs: p, division: p, topSeed: p };
    };
    return {
      season,
      week: 3,
      team: `t${String(i)}`,
      conference,
      cluster: `${String(season)}:${conference}`,
      elo: both(elo),
      even: both(even),
      outcome: { playoffs: y, division: y, topSeed: y },
    };
  });
}

void test("primary test: a clearly better model is 'elo better'; identical models are inconclusive", () => {
  const better = primaryTest(
    fake(
      800,
      (_, y) => (y ? 0.8 : 0.2),
      () => 0.4375,
    ),
    500,
  );
  assert.equal(better.verdict, "elo better");
  assert.equal(better.diff.clusters, 10);
  assert.equal(better.seasonsBelowZero, 5);
  assert.ok(better.diff.mean < -0.005);

  const same = primaryTest(
    fake(
      800,
      () => 0.4,
      () => 0.4,
    ),
    500,
  );
  assert.equal(same.verdict, "inconclusive");
  assert.equal(same.diff.mean, 0);

  const worse = primaryTest(
    fake(
      800,
      (_, y) => (y ? 0.2 : 0.8),
      () => 0.4375,
    ),
    500,
  );
  assert.equal(worse.verdict, "elo worse");
});

void test("primary test: a gain carried by too few seasons is not 'better'", () => {
  // better in two seasons, slightly worse in three
  const f = fake(
    800,
    (i, y) => (i % 5 < 2 ? (y ? 0.99 : 0.01) : y ? 0.42 : 0.46),
    () => 0.4375,
  );
  const r = primaryTest(f, 500);
  assert.equal(r.seasonsBelowZero, 2);
  assert.notEqual(r.verdict, "elo better");
});

void test("calibration: honest forecasts pass; forecasts pushed to the extremes are overconfident", () => {
  // outcomes drawn at the stated rate, deterministically: in each block of 10 at p = k/10, k qualify
  const honest: Forecast[] = [];
  const pushed: Forecast[] = [];
  let i = 0;
  for (let rep = 0; rep < 8; rep += 1) {
    for (let k = 1; k <= 9; k += 1) {
      for (let j = 0; j < 10; j += 1) {
        const y = j < k ? 1 : 0;
        const p = k / 10;
        const season = 2021 + (i % 5);
        const conference = i % 2 ? "AFC" : "NFC";
        const mk = (q: number): Forecast => ({
          season,
          week: 3,
          team: `t${String(i)}`,
          conference,
          cluster: `${String(season)}:${conference}`,
          elo: { playoffs: q, division: q, topSeed: q },
          even: { playoffs: 0.5, division: 0.5, topSeed: 0.5 },
          outcome: { playoffs: y, division: y, topSeed: y },
        });
        honest.push(mk(p));
        // same ordering, far more extreme
        pushed.push(mk(1 / (1 + Math.exp(-4 * Math.log(p / (1 - p))))));
        i += 1;
      }
    }
  }
  const a = calibration(honest, "elo", "playoffs", 300);
  assert.equal(a.verdict, "calibrated within what this sample can show");
  assert.ok(a.slope !== null && Math.abs(a.slope - 1) < 0.05);
  assert.equal(
    a.bands.reduce((s, b) => s + b.n, 0),
    honest.length,
  );
  const b = calibration(pushed, "elo", "playoffs", 300);
  assert.equal(b.verdict, "overconfident");
  assert.ok(b.slope !== null && b.slope < 0.7);
  assert.ok(b.slopeHi !== null && b.slopeHi < 1);
  assert.equal(b.failedFits, 0);
});

void test("logisticFit recovers a known slope and refuses separable data", () => {
  // outcomes at exactly the rate 1/(1+e^-(0.5 + 2x)) cannot be built from 0/1 rows,
  // so check the fixed point instead: honest forecasts give slope 1, intercept 0
  const x: number[] = [];
  const y: number[] = [];
  for (let k = 1; k <= 9; k += 1) {
    for (let j = 0; j < 10; j += 1) {
      x.push(Math.log(k / 10 / (1 - k / 10)));
      y.push(j < k ? 1 : 0);
    }
  }
  const fit = logisticFit(x, y);
  assert.ok(fit && Math.abs(fit.slope - 1) < 1e-6 && Math.abs(fit.intercept) < 1e-6);
  // halving every log-odds doubles the fitted slope
  const half = logisticFit(
    x.map((v) => v / 2),
    y,
  );
  assert.ok(half && Math.abs(half.slope - 2) < 1e-6);
  // perfectly separated outcomes have no finite fit
  assert.equal(logisticFit([-2, -1, 1, 2], [0, 0, 1, 1]), null);
  assert.equal(logisticFit([1, 2], [0, 1]), null);
});

void test("scores: Brier and the base-rate reference", () => {
  const s = scores(
    fake(
      160,
      (_, y) => y,
      () => 0.5,
    ),
    "playoffs",
  );
  assert.equal(s.brier.elo, 0);
  assert.equal(s.brier.even, 0.25);
  // 7 of 16 qualify: 0.4375 × 0.5625
  assert.ok(Math.abs(s.brier.baseRate - 0.4375 * 0.5625) < 1e-12);
});

void test("clusteredMean is seeded and two-sided", () => {
  const xs = Array.from({ length: 100 }, (_, i) => (i % 2 ? 0.01 : -0.01));
  const keys = xs.map((_, i) => `c${String(Math.floor(i / 10))}`);
  const a = clusteredMean(xs, keys, 500);
  assert.deepEqual(a, clusteredMean(xs, keys, 500));
  assert.equal(a.clusters, 10);
  assert.ok(a.p > 0.5);
  assert.throws(() => clusteredMean([], []), /no data/);
});

const KEY: Readonly<Record<string, string>> = { JAX: "JAC" };

function season2020(): ScheduleRow[] {
  const [head, ...lines] = readFileSync(
    join(import.meta.dirname, "fixtures", "nfl-regular-season-games-2020-2025.csv"),
    "utf8",
  )
    .trim()
    .split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  return lines
    .map((line) => {
      const cells = line.split(",").map((c) => c.replaceAll('"', ""));
      return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
    })
    .filter((g) => g["season"] === "2020")
    .map((g) => ({
      gameId: g["game_id"],
      season: 2020,
      week: Number(g["week"]),
      seasonType: "REG",
      homeTeamKey: `nfl:${KEY[g["home_team"]] ?? g["home_team"]}`,
      awayTeamKey: `nfl:${KEY[g["away_team"]] ?? g["away_team"]}`,
      kickoffMs: Date.parse(`${g["gameday"]}T18:00:00Z`),
      neutral: g["location"] === "Neutral",
      homeScore: Number(g["home_score"]),
      awayScore: Number(g["away_score"]),
    }));
}

void test("buildForecasts: one row per team and checkpoint, outcomes from the final standings (2020, not a scored season)", () => {
  const built = buildForecasts(new Map([[2020, season2020()]]), {
    seasons: [2020],
    weeks: [6, 12],
    sims: 40,
  });
  assert.equal(built.forecasts.length, 64);
  assert.equal(built.runs.length, 2);
  assert.ok(built.runs[0].remaining > built.runs[1].remaining);
  for (const week of [6, 12]) {
    const w = built.forecasts.filter((f) => f.week === week);
    for (const conference of ["AFC", "NFC"]) {
      const c = w.filter((f) => f.conference === conference);
      assert.equal(c.length, 16);
      assert.equal(
        c.reduce((s, f) => s + f.outcome.playoffs, 0),
        7,
      );
      assert.equal(
        c.reduce((s, f) => s + f.outcome.topSeed, 0),
        1,
      );
      assert.equal(
        c.reduce((s, f) => s + f.outcome.division, 0),
        4,
      );
      for (const m of ["elo", "even"] as const) {
        assert.ok(Math.abs(c.reduce((s, f) => s + f[m].playoffs, 0) - 7) < 1e-9);
      }
    }
  }
  // the same inputs give the same forecasts
  assert.deepEqual(
    built,
    buildForecasts(new Map([[2020, season2020()]]), { seasons: [2020], weeks: [6, 12], sims: 40 }),
  );
  assert.throws(() => buildForecasts(new Map(), { seasons: [2020] }), /no games/);
});

void test("analyse returns every table", () => {
  const a = analyse(
    fake(
      320,
      (_, y) => (y ? 0.7 : 0.3),
      () => 0.4375,
    ),
    200,
  );
  assert.equal(a.bySeason.length, 5);
  assert.equal(a.byWeek.length, 1);
  assert.equal(a.overall.playoffs.n, 320);
});
