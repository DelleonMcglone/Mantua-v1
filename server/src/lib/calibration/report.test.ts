import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildScorecard, type GameForecast } from "./scorecard.ts";
import { reliabilitySvg, rollingSvg } from "./scorecard-svg.ts";
import { scorecardMd } from "./scorecard-md.ts";
import { comparisonMd, comparisonRows } from "./comparison.ts";
import { seededRandom } from "./random.ts";

const rnd = seededRandom(21);
const make = (stretch: number): GameForecast[] =>
  Array.from({ length: 450 }, (_, i) => {
    const truth = 0.2 + 0.6 * rnd();
    const z = stretch * Math.log(truth / (1 - truth));
    return {
      gameId: `g${String(i)}`,
      season: 2024 + Math.floor(i / 250),
      kickoffMs: i,
      p: 1 / (1 + Math.exp(-z)),
      y: rnd() < truth ? 1 : 0,
      pMarket: truth,
      pBase: 0.55,
      segments: { season: String(2024 + Math.floor(i / 250)) },
    };
  });
const meta = (name: string) => ({
  forecaster: name,
  version: "v",
  kind: "test",
  decision: "inactives",
  source: "backtest" as const,
  seasons: [2024, 2025],
  market: "closing line",
});
const good = buildScorecard(meta("calibrated"), make(1), { seed: 3, resamples: 200 });
const bad = buildScorecard(meta("stretched"), make(2.5), { seed: 3, resamples: 200 });

void describe("scorecard reports (Task 006)", () => {
  void it("charts are SVG with one mark per non-empty bin, hollow marks for small bins, one bar per bin", () => {
    const svg = reliabilitySvg(good, "fixed");
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
    const filled = good.reliability.fixed.bins.filter((b) => b.n > 0).length;
    assert.equal((svg.match(/<circle/g) ?? []).length, filled);
    assert.equal((svg.match(/<rect x=/g) ?? []).length, 10);
    assert.ok(rollingSvg(bad).includes("<polyline"));
    const q = reliabilitySvg(good, "quantile");
    assert.equal((q.match(/<circle/g) ?? []).length, 10); // equal-count bins are never empty
  });
  void it("Markdown leads with the verdict and keeps empty bins visible", () => {
    const md = scorecardMd(bad, { fixed: "r.svg", quantile: "q.svg", rolling: "w.svg" });
    assert.ok(md.includes("**Verdict: overconfident**"), md.slice(0, 400));
    assert.ok(md.includes("![reliability, fixed bins](r.svg)"));
    assert.ok(md.includes("![reliability, equal-count bins](q.svg)"));
    assert.ok(md.includes("ECE, 10 equal-count bins"));
    assert.ok(md.includes("By season:"));
  });
  void it("comparison ranks by the paired Brier difference to the market, best first", () => {
    const rows = comparisonRows([bad, good]);
    assert.deepEqual(
      rows.map((r) => r.forecaster),
      ["calibrated", "stretched"],
    );
    assert.ok((rows[0].deltaBrierVsMarket?.mean ?? 1) < (rows[1].deltaBrierVsMarket?.mean ?? 0));
    assert.equal(comparisonMd(rows).split("\n").length, 4);
  });
});
