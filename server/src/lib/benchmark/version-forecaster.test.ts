import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { disagreementSummary, forecasterForVersion } from "./version-forecaster.ts";
import type { BenchGame } from "./forecaster.ts";
import type { ScoredGame } from "./harness.ts";
import { declareThreeWaySplit } from "./oos.ts";
import { resolveVersion } from "./versions.ts";

const H = 3_600_000;
const K = Date.parse("2023-09-10T17:00:00Z");
const games: BenchGame[] = [];
let n = 0;
for (const season of [2022, 2023, 2024, 2025]) {
  for (let w = 1; w <= 8; w += 1) {
    n += 1;
    games.push({
      gameId: `${String(season)}_${String(w)}`,
      season,
      week: w,
      seasonType: "REG",
      home: w % 2 ? "A" : "B",
      away: w % 2 ? "B" : "A",
      kickoffMs: K + (season - 2023) * 365 * 24 * H + w * 7 * 24 * H,
      neutral: false,
      homeScore: n % 3 === 0 ? 10 : 24,
      awayScore: 17,
    });
  }
}
const decision = { kind: "offset", hoursBefore: 1 } as const;

void describe("forecasterForVersion (Task 003)", () => {
  void it("names the forecaster after the version and applies no calibrator for v_current", async () => {
    const f = await forecasterForVersion(
      resolveVersion("v_current"),
      games,
      declareThreeWaySplit([2022], [2023, 2024], [2025]),
      decision,
    );
    assert.equal(f.source, "v_current");
    assert.match(f.version, /^v_current@[0-9a-f]{16}$/);
    const p = await f.predict("2025_3", K + 2 * 365 * 24 * H + 3 * 7 * 24 * H - H);
    assert.ok(p);
    assert.equal(p.metadata["calibrator"], null);
  });
  void it("fits the calibrator on the calibration seasons only and stamps its parameters", async () => {
    const f = await forecasterForVersion(
      resolveVersion("v_fix_structural_platt"),
      games,
      declareThreeWaySplit([2022], [2023, 2024], [2025]),
      decision,
    );
    assert.equal(f.source, "v_fix_structural_platt");
    const p = await f.predict("2025_3", K + 2 * 365 * 24 * H + 3 * 7 * 24 * H - H);
    assert.ok(p);
    const cal = p.metadata["calibrator"] as {
      name: string;
      params: Record<string, number>;
      fittedOn: number[];
      n: number;
    };
    assert.equal(cal.name, "platt");
    assert.deepEqual(cal.fittedOn, [2023, 2024]);
    assert.equal(cal.n, 16);
    assert.ok(typeof cal.params["slope"] === "number");
  });
});

void describe("disagreementSummary", () => {
  const sg = (pModel: number, pMarket: number, y: 0 | 1): ScoredGame => ({
    gameId: "g",
    season: 2025,
    week: 1,
    seasonType: "REG",
    kickoffMs: K,
    neutral: false,
    decisionMs: K - H,
    pModel,
    pMarket,
    y,
    modelAsOf: K - H,
    marketAsOf: K - H,
  });
  void it("histograms model − market in 0.05 bins and counts underdog and favourite edges of 0.10 or more", () => {
    const d = disagreementSummary([
      sg(0.5, 0.7, 0),
      sg(0.55, 0.7, 1),
      sg(0.85, 0.7, 1),
      sg(0.3, 0.3, 0),
    ]);
    assert.equal(
      d.histogram.reduce((s, b) => s + b.n, 0),
      4,
    );
    assert.deepEqual(d.underdogEdges, { n: 2, modelSideWon: 1 }); // model leaned to the market underdog twice; the dog won once
    assert.deepEqual(d.favouriteEdges, { n: 1, modelSideWon: 1 });
    assert.ok(Math.abs(d.meanAbsGap - (0.2 + 0.15 + 0.15 + 0) / 4) < 1e-9);
  });
});
