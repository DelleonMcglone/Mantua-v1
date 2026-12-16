import assert from "node:assert/strict";
import { test } from "node:test";

import type { LeagueEloParams } from "./model.ts";
import {
  type BacktestFinal,
  MIN_PAIRED_GAMES,
  type ScoredGame,
  backtestLeague,
  brier,
  homeEce,
  resultOf,
  scoreLeague,
} from "./report.ts";

void test("multi-class Brier: perfect is 0, a coin flip on a two-way game is 0.5", () => {
  assert.equal(brier({ home: 1, away: 0 }, 0), 0);
  assert.equal(brier({ home: 0.5, away: 0.5 }, 1), 0.5);
  assert.equal(brier({ home: 0.5, away: 0.5 }, 2), 0);
  assert.ok(Math.abs(brier({ home: 0.4, away: 0.3, draw: 0.3 }, 2) - (0.16 + 0.09 + 0.49)) < 1e-12);
});

void test("results and calibration error", () => {
  assert.equal(resultOf(3, 1), 0);
  assert.equal(resultOf(1, 3), 1);
  assert.equal(resultOf(2, 2), 2);
  assert.equal(homeEce([]), null);
  const perfect = Array.from({ length: 10 }, (_, i) => ({ p: 0.75, won: i < 3 ? false : i < 10 }));
  // 7 of 10 at 0.75 → 0.05
  const e = homeEce(perfect);
  assert.ok(e !== null && Math.abs(e - 0.05) < 1e-12);
});

const g = (model: number, line: number | null, result: 0 | 1): ScoredGame => ({
  model: { home: model, away: 1 - model },
  line: line === null ? null : { home: line, away: 1 - line },
  result,
});

void test("too few paired games is 'not yet', whatever the scores", () => {
  const s = scoreLeague(Array.from({ length: 50 }, (_, i) => g(0.7, 0.5, i % 10 < 7 ? 0 : 1)));
  assert.equal(s.verdict, "not yet");
  assert.equal(s.paired, 50);
});

void test("a model level with the book fails; one clearly better is a candidate", () => {
  const n = MIN_PAIRED_GAMES + 100;
  const outcome = (i: number): 0 | 1 => (i % 10 < 7 ? 0 : 1);
  const level = scoreLeague(Array.from({ length: n }, (_, i) => g(0.7, 0.7, outcome(i))));
  assert.equal(level.verdict, "fails");
  const better = scoreLeague(Array.from({ length: n }, (_, i) => g(0.7, 0.5, outcome(i))));
  assert.equal(better.verdict, "candidate");
  assert.ok(better.diff && better.diff.hi < 0);
});

void test("the backtest forecasts each game from earlier games only", () => {
  const P: LeagueEloParams = { k: 20, home: 0, carry: 1, minGames: 1 };
  const t = 1_800_000_000;
  const finals: BacktestFinal[] = [
    {
      home: "A",
      away: "B",
      homeScore: 2,
      awayScore: 1,
      startsAt: t,
      neutral: false,
      lineHomeBps: null,
      lineDrawBps: null,
    },
    // Same moment as the first: forecast before the first is rated, so no
    // rating yet for C and D, and A/B's result is not seen by it.
    {
      home: "C",
      away: "D",
      homeScore: 2,
      awayScore: 1,
      startsAt: t,
      neutral: false,
      lineHomeBps: null,
      lineDrawBps: null,
    },
    {
      home: "A",
      away: "B",
      homeScore: 2,
      awayScore: 1,
      startsAt: t + 100,
      neutral: false,
      lineHomeBps: 6_000,
      lineDrawBps: null,
    },
  ];
  const { scored, skipped } = backtestLeague(finals, P);
  assert.equal(skipped, 2);
  assert.equal(scored.length, 1);
  assert.ok((scored[0]?.model.home ?? 0) > 0.5);
  assert.deepEqual(scored[0]?.line, { home: 0.6, away: 0.4 });
});
