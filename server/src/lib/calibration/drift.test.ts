import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calibrationFit } from "./logistic.ts";
import { driftAlert, driftBaseline, rollingWindows, type TimedPair } from "./rolling.ts";
import { seededRandom } from "./random.ts";

const rnd = seededRandom(77);
/** Five seasons of 284 games; from `driftFrom` on, forecasts are stretched ×`stretch` in log-odds. */
const sample = (driftFrom = Infinity, stretch = 1): TimedPair[] =>
  Array.from({ length: 1420 }, (_, i) => {
    const truth = 0.15 + 0.7 * rnd();
    const z = (i >= driftFrom ? stretch : 1) * Math.log(truth / (1 - truth));
    return {
      p: 1 / (1 + Math.exp(-z)),
      y: rnd() < truth ? 1 : 0,
      season: 2021 + Math.floor(i / 284),
      kickoffMs: i,
    };
  });
const alerts = (runs: number, make: () => TimedPair[], baselineFrom: () => TimedPair[]) => {
  let n = 0;
  for (let k = 0; k < runs; k += 1) {
    const back = baselineFrom();
    const base = driftBaseline(rollingWindows(back), calibrationFit(back)?.slope ?? null);
    if (driftAlert(rollingWindows(make()), base).alert) n += 1;
  }
  return n / runs;
};

void describe("drift alert error rates (Task 006, simulated)", () => {
  void it("a calibrated forecaster against its own calibrated backtest: false alarms under 5% per five seasons", () => {
    const rate = alerts(
      80,
      () => sample(),
      () => sample(),
    );
    assert.ok(rate < 0.05, String(rate));
  });
  void it("a forecaster that turns badly over-confident (log-odds ×3) half-way through is caught most of the time", () => {
    const rate = alerts(
      40,
      () => sample(710, 3),
      () => sample(),
    );
    assert.ok(rate > 0.8, String(rate));
  });
  void it("the window ECE baseline is the mean ECE of same-size windows, far above the pooled ECE", () => {
    const s = sample();
    const base = driftBaseline(rollingWindows(s), 1);
    assert.ok(base.ece !== null && base.ece > 0.05, String(base.ece));
  });
});
