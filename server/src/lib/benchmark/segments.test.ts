import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  disagreementTopDecile,
  favouriteBuckets,
  MIN_SEGMENT_N,
  segmentBy,
  weekRange,
} from "./segments.ts";
import type { ScoredGame } from "./harness.ts";

const K = Date.parse("2025-09-07T17:00:00Z");
const sg = (
  id: string,
  pModel: number,
  pMarket: number,
  y: 0 | 1,
  over: Partial<ScoredGame> = {},
): ScoredGame => ({
  gameId: id,
  season: 2025,
  week: 1,
  seasonType: "REG",
  kickoffMs: K,
  neutral: false,
  decisionMs: K - 3_600_000,
  pModel,
  pMarket,
  y,
  modelAsOf: K - 3_600_000,
  marketAsOf: K - 3_600_000,
  ...over,
});
const games = [
  sg("a", 0.55, 0.65, 1), // market favourite home 65 → 60–70 bucket; model gives fav 0.55
  sg("b", 0.5, 0.35, 0), // market favourite AWAY 65 → 60–70; model gives fav 0.5; away won → fav won
  sg("c", 0.8, 0.85, 1), // 80+
  sg("d", 0.6, 0.72, 0, { seasonType: "POST", week: 19 }), // 70–80, fav lost
  sg("e", 0.52, 0.55, 1), // 50–60
];

void describe("favouriteBuckets (Task 002)", () => {
  const b = favouriteBuckets(games);
  void it("four buckets by the market favourite's probability, every one flagged small under 30 games", () => {
    assert.deepEqual(
      b.map((x) => x.name),
      ["50–60", "60–70", "70–80", "80+"],
    );
    assert.deepEqual(
      b.map((x) => x.n),
      [1, 2, 1, 1],
    );
    assert.ok(b.every((x) => x.small));
    assert.equal(MIN_SEGMENT_N, 30);
  });
  void it("shows what the model gave the market favourite against how often it won", () => {
    const mid = b[1];
    assert.ok(mid);
    assert.ok(Math.abs(mid.meanMarketFavProb - 0.65) < 1e-9);
    assert.ok(Math.abs(mid.meanModelFavProb - 0.525) < 1e-9); // (0.55 + 0.5) / 2
    assert.equal(mid.favouriteWinRate, 1); // both favourites won
    assert.ok(Math.abs(mid.modelBrier - ((0.55 - 1) ** 2 + (0.5 - 0) ** 2) / 2) < 1e-9);
    assert.ok(Math.abs(mid.marketBrier - ((0.65 - 1) ** 2 + (0.35 - 0) ** 2) / 2) < 1e-9);
    assert.ok(mid.diff > 0);
  });
});

void describe("segmentBy and weekRange", () => {
  void it("week ranges are ranges, not counts; playoffs are their own segment", () => {
    assert.equal(weekRange({ week: 1, seasonType: "REG" }), "early (wk 1–6)");
    assert.equal(weekRange({ week: 7, seasonType: "REG" }), "mid (wk 7–12)");
    assert.equal(weekRange({ week: 18, seasonType: "REG" }), "late (wk 13+)");
    assert.equal(weekRange({ week: 19, seasonType: "POST" }), "playoffs");
  });
  void it("segmentBy groups and scores by any key, in first-seen order", () => {
    const s = segmentBy(games, (g) =>
      g.pMarket > 0.5 ? "home favourite" : g.pMarket < 0.5 ? "away favourite" : "pick",
    );
    assert.deepEqual(
      s.map((x) => [x.name, x.n]),
      [
        ["home favourite", 4],
        ["away favourite", 1],
      ],
    );
  });
});

void describe("disagreementTopDecile", () => {
  void it("takes the top decile of |model − market| (at least one game) and says how those games resolved", () => {
    const d = disagreementTopDecile(games);
    assert.equal(d.n, 1);
    assert.equal(d.games[0]?.gameId, "b"); // |0.5 − 0.35| = 0.15 is the largest gap
    assert.equal(d.marketSideWon, 1);
    assert.equal(d.modelSideWon, 0); // the model had no side (0.5)
    assert.ok(d.threshold >= 0.12);
  });
});
