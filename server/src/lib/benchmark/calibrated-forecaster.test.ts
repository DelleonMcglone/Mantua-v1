import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyLogitCalibration,
  CalibratedForecaster,
  fitCalibrationOnSeasons,
} from "./calibrated-forecaster.ts";
import type { BenchGame, Forecast, Forecaster } from "./forecaster.ts";
import { declareSplit } from "./oos.ts";

const close = (a: number, b: number, eps = 1e-6) => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};
const H = 3_600_000;
const K0 = Date.parse("2024-09-08T17:00:00Z");

void describe("applyLogitCalibration (Task 003)", () => {
  void it("stretches on the logit scale: p = 0.6, slope 2 → 0.6923", () => {
    close(
      applyLogitCalibration(0.6, { slope: 2, intercept: 0 }),
      1 / (1 + Math.exp(-2 * Math.log(1.5))),
    );
  });
  void it("slope 1, intercept 0 is the identity; 0.5 stays 0.5 under any slope", () => {
    close(applyLogitCalibration(0.37, { slope: 1, intercept: 0 }), 0.37);
    close(applyLogitCalibration(0.5, { slope: 3, intercept: 0 }), 0.5);
  });
  void it("an intercept shifts toward home", () => {
    assert.ok(applyLogitCalibration(0.5, { slope: 1, intercept: 0.2 }) > 0.5);
  });
});

// A timid inner forecaster: its true odds are twice as extreme as it says.
const games: BenchGame[] = [];
let i = 0;
for (const season of [2023, 2024, 2025]) {
  for (let w = 1; w <= 12; w += 1) {
    for (let k = 0; k < 10; k += 1) {
      i += 1;
      const trueP = 0.05 + ((i * 37) % 90) / 100;
      games.push({
        gameId: `${String(season)}_${String(w)}_${String(k)}`,
        season,
        week: w,
        seasonType: "REG",
        home: "A",
        away: "B",
        kickoffMs: K0 + (season - 2024) * 365 * 24 * H + w * 7 * 24 * H,
        neutral: false,
        homeScore: (i * 7919) % 100 < trueP * 100 ? 21 : 10,
        awayScore: 17,
      });
    }
  }
}
const timid: Forecaster = {
  source: "timid",
  version: "t1",
  predict: (id, asOf): Promise<Forecast | null> => {
    const n = Number(id.split("_").join("")) % 1000;
    const g = games.find((x) => x.gameId === id);
    if (!g) return Promise.resolve(null);
    const idx = games.indexOf(g) + 1;
    const trueP = 0.05 + ((idx * 37) % 90) / 100;
    const z = Math.log(trueP / (1 - trueP)) / 2;
    return Promise.resolve({
      pHomeWin: 1 / (1 + Math.exp(-z)),
      asOf,
      source: "timid",
      metadata: { n },
    });
  },
};

void describe("fitCalibrationOnSeasons + CalibratedForecaster", () => {
  void it("fits on the training seasons only and recovers the stretch", async () => {
    const split = declareSplit([2023, 2024], [2025]);
    const fit = await fitCalibrationOnSeasons(games, timid, split, {
      kind: "offset",
      hoursBefore: 1,
    });
    assert.ok(fit);
    assert.equal(fit.n, 240);
    assert.ok(fit.slope > 1.6 && fit.slope < 2.4, `slope ${String(fit.slope)}`);
    const cal = new CalibratedForecaster(timid, fit, split.trainSeasons);
    assert.equal(cal.source, "timid+logit-calibration");
    assert.match(cal.version, /^t1\+cal\(slope=\d\.\d{3},intercept=-?\d\.\d{3};train=2023,2024\)$/);
    const raw = await timid.predict("2025_1_0", K0);
    const adj = await cal.predict("2025_1_0", K0);
    assert.ok(raw && adj);
    assert.equal(adj.asOf, raw.asOf);
    assert.ok(Math.abs(adj.pHomeWin - 0.5) > Math.abs(raw.pHomeWin - 0.5)); // sharper
    assert.equal(adj.metadata["rawPHomeWin"], raw.pHomeWin);
  });
  void it("refuses to fit when the split has no training season with outcomes", async () => {
    const split = declareSplit([2019], [2025]);
    assert.equal(
      await fitCalibrationOnSeasons(games, timid, split, { kind: "offset", hoursBefore: 1 }),
      null,
    );
  });
});
