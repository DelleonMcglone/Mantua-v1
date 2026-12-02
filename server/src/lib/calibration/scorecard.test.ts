import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildScorecard, SCORECARD_SCHEMA, type GameForecast } from "./scorecard.ts";
import { brier } from "./scores.ts";
import { seededRandom } from "./random.ts";

const rnd = seededRandom(5);
const rows: GameForecast[] = Array.from({ length: 800 }, (_, i) => {
  const truth = 0.15 + 0.7 * rnd();
  const y: 0 | 1 = rnd() < truth ? 1 : 0;
  // Over-confident forecaster: log-odds stretched by 2.
  const z = 2 * Math.log(truth / (1 - truth));
  return {
    gameId: `g${String(i)}`,
    season: 2021 + Math.floor(i / 200),
    kickoffMs: i,
    p: 1 / (1 + Math.exp(-z)),
    y,
    pMarket: truth,
    pBase: 0.55,
    segments: { season: String(2021 + Math.floor(i / 200)), parity: i % 2 ? "odd" : null },
  };
});
const meta = {
  forecaster: "stretched",
  version: "t",
  kind: "test",
  decision: "inactives",
  source: "backtest" as const,
  seasons: [2021, 2022, 2023, 2024],
  market: "truth",
};

void describe("buildScorecard (Task 006)", () => {
  const sc = buildScorecard(meta, rows, { seed: 9, resamples: 300 });
  void it("versioned, sized, seeded", () => {
    assert.equal(sc.schema, SCORECARD_SCHEMA);
    assert.equal(sc.n, 800);
    assert.equal(sc.seed, 9);
  });
  void it("detects the over-confidence it was built with: slope ≈ 0.5, interval below 1, verdict overconfident", () => {
    assert.ok(
      sc.slope.value !== null && Math.abs(sc.slope.value - 0.5) < 0.1,
      String(sc.slope.value),
    );
    assert.ok(sc.slope.ci && sc.slope.ci[1] < 1);
    assert.equal(sc.verdict.verdict, "overconfident");
  });
  void it("skill against the true probabilities is negative, against a flat base rate positive", () => {
    assert.ok((sc.skill.market.brierSkill ?? 0) < 0);
    assert.ok(sc.skill.market.deltaBrier && sc.skill.market.deltaBrier.lo > 0);
    assert.ok((sc.skill.baseRate.brierSkill ?? 0) > 0);
    assert.equal(sc.skill.market.n, 800);
  });
  void it("every interval brackets its estimate; decomposition sums to the Brier score", () => {
    for (const e of [
      sc.brier,
      sc.logLoss,
      sc.reliability.fixed.ece,
      sc.reliability.quantile.ece,
      sc.auc,
    ]) {
      assert.ok(e.ci && e.value !== null && e.ci[0] <= e.value && e.value <= e.ci[1]);
    }
    const d = sc.decomposition.fixedBins;
    assert.ok(d);
    const sum =
      d.reliability - d.resolution + d.uncertainty + d.withinBinVariance - d.withinBinCovariance;
    assert.ok(Math.abs(sum - (brier(rows) ?? 0)) < 1e-12);
  });
  void it("segments, rolling windows and a drift check come with it; reproducible for a seed", () => {
    assert.deepEqual(
      sc.segments.season.map((s) => s.n),
      [200, 200, 200, 200],
    );
    assert.equal(sc.segments.parity.length, 1);
    assert.equal(sc.rolling.windows.length, 8);
    assert.equal(sc.rolling.drift.breaches.length, 8);
    assert.deepEqual(buildScorecard(meta, rows, { seed: 9, resamples: 300 }), sc);
  });
});
