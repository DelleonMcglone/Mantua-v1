import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clusteredMean,
  latestAtOrBefore,
  logisticFit,
  logLoss,
  scoreGames,
  summarize,
  testFamily,
  type StudyGame,
} from "./devig-study.ts";

const H = 3_600_000;
const KICK = Date.UTC(2025, 8, 7, 17);

function game(
  id: string,
  week: string,
  home: number,
  away: number,
  rows: StudyGame["rows"],
): StudyGame {
  return { gameId: id, kickoffMs: KICK, week, homeScore: home, awayScore: away, rows };
}

void test("latestAtOrBefore is strict point in time", () => {
  const rows = [
    { asOfMs: KICK - 30 * H, book: "a", homePrice: -150, awayPrice: 130 },
    { asOfMs: KICK - 24 * H, book: "a", homePrice: -150, awayPrice: 130 },
    { asOfMs: KICK - 23 * H, book: "a", homePrice: -150, awayPrice: 130 },
  ];
  assert.equal(latestAtOrBefore(rows, KICK - 24 * H), KICK - 24 * H);
  assert.equal(latestAtOrBefore(rows, KICK - 24 * H - 1), KICK - 30 * H);
  assert.equal(latestAtOrBefore(rows, KICK - 31 * H), null);
});

void test("scoreGames: median across books per method, exclusions counted", () => {
  const rows = (asOf: number) => [
    { asOfMs: asOf, book: "a", homePrice: -150, awayPrice: 130 },
    { asOfMs: asOf, book: "b", homePrice: -160, awayPrice: 140 },
    { asOfMs: asOf, book: "c", homePrice: -140, awayPrice: 120 },
    { asOfMs: asOf, book: "bad", homePrice: 100, awayPrice: 100 }, // no margin
  ];
  const games = [
    game("g1", "REG-1", 24, 17, [...rows(KICK - 24 * H), ...rows(KICK - H)]),
    game("tie", "REG-1", 20, 20, rows(KICK - H)),
    // only a stale snapshot for t1 (5 h before); nothing at all before t24
    game("g3", "REG-2", 10, 3, rows(KICK - 5 * H)),
  ];
  const { scored, exclusions, maxShinAdditiveGap } = scoreGames(games);
  assert.equal(exclusions.ties, 1);
  assert.equal(exclusions.noSnapshot.t24, 1);
  assert.equal(exclusions.staleSnapshot.t1, 1);
  assert.equal(exclusions.badBookQuotes.t1, 1);
  assert.equal(scored.length, 2);
  const s = scored[0];
  assert.equal(s.books, 3);
  // proportional per book: 0.6/(0.6+0.43478…) etc.; median is book a's
  const imp = (ml: number) => (ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100));
  const propA = imp(-150) / (imp(-150) + imp(130));
  assert.ok(Math.abs(s.p.proportional - propA) < 1e-12);
  // two-way: Shin equals additive
  assert.ok(maxShinAdditiveGap < 1e-9);
  // the favourite gets more under additive and power than under proportional
  assert.ok(s.p.additive > s.p.proportional);
  assert.ok(s.p.power > s.p.proportional);
});

void test("clusteredMean: centred data is not significant; shifted data is", () => {
  const keys = Array.from({ length: 200 }, (_, i) => `w${String(i % 20)}`);
  const noise = keys.map((_, i) => ((i * 7919) % 101) / 100 - 0.5);
  const centred = noise.map((x) => x - noise.reduce((s, y) => s + y, 0) / noise.length);
  const a = clusteredMean(centred, keys);
  assert.ok(a);
  assert.ok(a.p > 0.5, `p ${String(a.p)}`);
  assert.ok(a.lo < 0 && a.hi > 0);
  const b = clusteredMean(
    centred.map((x) => x - 0.2),
    keys,
  );
  assert.ok(b);
  assert.ok(b.p < 0.01);
  assert.ok(b.hi < 0);
  assert.equal(b.clusters, 20);
  // deterministic with the fixed seed
  assert.deepEqual(clusteredMean(centred, keys), a);
});

void test("testFamily runs four Holm-adjusted tests and returns inconclusive on identical methods", () => {
  const scored = Array.from({ length: 40 }, (_, i) => {
    const p = { proportional: 0.6, additive: 0.6, power: 0.6, shin: 0.6 };
    return {
      gameId: `g${String(i)}`,
      week: `w${String(i % 8)}`,
      time: i % 2 ? ("t1" as const) : ("t24" as const),
      y: i % 3 ? (1 as const) : (0 as const),
      books: 1,
      p,
      perBook: [{ book: "a", p }],
    };
  });
  const fam = testFamily(scored);
  assert.deepEqual(
    fam.map((f) => f.id),
    ["H1", "H2", "H3", "H4"],
  );
  for (const f of fam) {
    assert.equal(f.diff?.mean, 0);
    assert.equal(f.verdict, "inconclusive");
  }
  const sum = summarize(scored);
  assert.equal(sum.length, 8);
  assert.ok(
    Math.abs(
      sum[0].logLoss -
        scored.filter((s) => s.time === "t24").reduce((s, x) => s + logLoss(0.6, x.y), 0) / 20,
    ) < 1e-12,
  );
});

void test("logisticFit recovers a known slope", () => {
  const xs: number[] = [];
  const ys: (0 | 1)[] = [];
  // deterministic sample from p = sigmoid(0.5 + 2x)
  for (let i = 0; i < 4000; i += 1) {
    const x = ((i % 200) - 100) / 50;
    const p = 1 / (1 + Math.exp(-(0.5 + 2 * x)));
    ys.push((i * 0.6180339887) % 1 < p ? 1 : 0);
    xs.push(x);
  }
  const fit = logisticFit(xs, ys);
  assert.ok(fit);
  assert.ok(Math.abs(fit.slope - 2) < 0.2, String(fit.slope));
  assert.ok(Math.abs(fit.intercept - 0.5) < 0.2, String(fit.intercept));
});
