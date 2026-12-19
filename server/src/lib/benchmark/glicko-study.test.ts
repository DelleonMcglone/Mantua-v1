import assert from "node:assert/strict";
import { test } from "node:test";

import type { EloFinal, LeagueEloParams } from "../forecast/schedule-elo/model.ts";
import {
  clusteredDiff,
  describe,
  runLeague,
  testFamily,
  type LeagueRun,
  type StudyScoredGame,
} from "./glicko-study.ts";

const DAY = 86_400;
const P: LeagueEloParams = { k: 20, home: 100, carry: 0.75, minGames: 2 };
const W = { from: 10 * DAY, to: 1000 * DAY };

/** A round robin of four teams, one game a day, home side wins when its index is lower. */
function season(startDay: number, days: number): (EloFinal & { gameId: string })[] {
  const t = ["A", "B", "C", "D"];
  const out: (EloFinal & { gameId: string })[] = [];
  for (let d = 0; d < days; d += 1) {
    const i = d % 4;
    const j = (d + 1 + Math.floor(d / 4)) % 4;
    if (i === j) continue;
    out.push({
      gameId: `g${String(startDay + d)}`,
      home: t[i],
      away: t[j],
      homeScore: i < j ? 3 : 1,
      awayScore: i < j ? 1 : 3,
      startsAt: (startDay + d) * DAY + 3600,
      neutral: false,
    });
  }
  return out;
}

void test("runLeague scores only window games with both forecasts, counting the rest", () => {
  const finals = season(0, 60);
  const run = runLeague("nba", finals, P, W);
  assert.equal(run.finals, finals.length);
  assert.ok(run.inWindow > 0 && run.scored.length > 0);
  assert.equal(run.inWindow, run.scored.length + run.ties + run.noForecast);
  for (const g of run.scored) {
    assert.ok(Math.abs(g.elo.home + g.elo.away - 1) < 1e-3);
    assert.ok(Math.abs(g.glicko.home + g.glicko.away - 1) < 1e-3);
    assert.ok(g.cluster.startsWith("nba:"));
  }
});

void test("a forecast never uses a final from its own day", () => {
  const base = season(0, 40);
  const day = 50;
  const first = {
    gameId: "x1",
    home: "A",
    away: "B",
    homeScore: 0,
    awayScore: 9,
    startsAt: day * DAY + 1000,
    neutral: false,
  };
  const second = { ...first, gameId: "x2", startsAt: day * DAY + 5000 };
  const flipped = { ...first, homeScore: 9, awayScore: 0 };
  const a = runLeague("nba", [...base, first, second], P, W);
  const b = runLeague("nba", [...base, flipped, second], P, W);
  const pick = (r: typeof a) => r.scored.find((g) => g.gameId === "x2");
  // the same-day result of x1 must not move the forecast for x2
  assert.deepEqual(pick(a)?.elo, pick(b)?.elo);
  assert.deepEqual(pick(a)?.glicko, pick(b)?.glicko);
});

void test("early-season flag follows the off-season gap", () => {
  const finals = [...season(0, 40), ...season(200, 40)];
  const run = runLeague("nba", finals, P, W);
  const late = run.scored.filter((g) => Number(g.cluster.split(":")[1]) >= 230);
  const opening = run.scored.filter((g) => {
    const d = Number(g.cluster.split(":")[1]);
    return d >= 200 && d < 205;
  });
  assert.ok(opening.length > 0 && opening.every((g) => g.early));
  assert.ok(late.length > 0 && late.every((g) => !g.early));
});

void test("soccer: draws are scored three-way, not dropped", () => {
  const soccer: LeagueEloParams = { ...P, drawRate: 0.26 };
  const finals = season(0, 60).map((g, i) =>
    i % 5 === 0 ? { ...g, homeScore: 1, awayScore: 1 } : g,
  );
  const run = runLeague("epl", finals, soccer, W);
  assert.equal(run.ties, 0);
  assert.ok(run.scored.some((g) => g.result === 2));
  assert.ok(run.scored.every((g) => g.glicko.draw !== undefined && g.elo.draw !== undefined));
});

function fake(league: string, n: number, eloHome: number, glickoHome: number): LeagueRun {
  const scored: StudyScoredGame[] = Array.from({ length: n }, (_, i) => ({
    league,
    gameId: `${league}${String(i)}`,
    cluster: `${league}:${String(i % 50)}`,
    result: i % 3 === 0 ? (1 as const) : (0 as const),
    elo: { home: eloHome, away: 1 - eloHome },
    glicko: { home: glickoHome, away: 1 - glickoHome },
    early: i % 10 === 0,
    meanRd: 80,
  }));
  return { league, finals: n, inWindow: n, scored, ties: 0, noForecast: 0 };
}

void test("family: leagues under 300 are untested; verdicts follow Holm and the practical threshold", () => {
  // home wins 2/3: 0.667 is better than 0.5, by a large margin
  const runs = [
    fake("nba", 600, 0.5, 0.667),
    fake("nhl", 600, 0.6, 0.6),
    fake("wnba", 100, 0.5, 0.6),
  ];
  const { tests, untested } = testFamily(runs);
  assert.deepEqual(
    tests.map((t) => t.id),
    ["H-nba", "H-nhl", "H-early"],
  );
  assert.deepEqual(untested, [{ league: "wnba", games: 100 }]);
  assert.equal(tests[0].verdict, "glicko better");
  assert.equal(tests[1].verdict, "inconclusive");
  assert.equal(tests[1].diff?.mean, 0);
  // H-early pools the early games of nba and nhl only
  assert.equal(tests[2].games, 120);
});

void test("clusteredDiff is seeded and resamples whole clusters", () => {
  const xs = Array.from({ length: 100 }, (_, i) => (i % 2 ? 0.01 : -0.01));
  const keys = xs.map((_, i) => `c${String(Math.floor(i / 10))}`);
  const a = clusteredDiff(xs, keys);
  assert.deepEqual(a, clusteredDiff(xs, keys));
  assert.equal(a?.clusters, 10);
  assert.ok(a);
  assert.ok(a.p > 0.5);
});

void test("describe reports both models", () => {
  const d = describe(fake("nba", 30, 0.5, 0.6).scored);
  assert.equal(d.models.length, 2);
  assert.equal(d.games, 30);
  assert.equal(d.early, 3);
  assert.ok(d.models[1].brier < d.models[0].brier);
});
