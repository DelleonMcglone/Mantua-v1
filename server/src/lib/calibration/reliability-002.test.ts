import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calibrationFit } from "../calibration/logistic.ts";
import {
  expectedCalibrationError,
  reliabilityTable,
  sharpness,
} from "../calibration/reliability.ts";

const close = (a: number | null, b: number, eps = 1e-6) => {
  assert.ok(a !== null && Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};

void describe("reliabilityTable (Task 002)", () => {
  const pairs = [
    { p: 0.05, y: 0 as const },
    { p: 0.55, y: 1 as const },
    { p: 0.58, y: 0 as const },
    { p: 0.95, y: 1 as const },
    { p: 1.0, y: 1 as const },
  ];
  const t = reliabilityTable(pairs);
  void it("ten equal-width bins; p = 1 falls in the last bin", () => {
    assert.equal(t.length, 10);
    assert.equal(t[0]?.n, 1);
    assert.equal(t[5]?.n, 2);
    assert.equal(t[9]?.n, 2);
    close(t[5]?.meanP ?? null, 0.565);
    close(t[5]?.hitRate ?? null, 0.5);
    assert.equal(t[3]?.n, 0);
    assert.equal(t[3]?.meanP, null);
  });
  void it("ECE is the count-weighted mean |meanP − hitRate|", () => {
    const ece = (1 * 0.05 + 2 * 0.065 + 2 * Math.abs(0.975 - 1)) / 5;
    close(expectedCalibrationError(pairs), ece);
  });
});

void describe("calibrationFit (logistic regression of y on logit p)", () => {
  // A long perfectly calibrated sample: slope ≈ 1, intercept ≈ 0.
  const calibrated: { p: number; y: 0 | 1 }[] = [];
  for (let i = 1; i <= 99; i += 1) {
    const p = i / 100;
    for (let k = 0; k < 100; k += 1) calibrated.push({ p, y: k < Math.round(p * 100) ? 1 : 0 });
  }
  void it("recovers slope 1, intercept 0 on calibrated data", () => {
    const fit = calibrationFit(calibrated);
    assert.ok(fit);
    close(fit.slope, 1, 0.02);
    close(fit.intercept, 0, 0.02);
  });
  void it("a model that is too timid (true odds twice as extreme) gets slope ≈ 2", () => {
    const timid = calibrated.map(({ p, y }) => {
      const z = Math.log(p / (1 - p)) / 2;
      return { p: 1 / (1 + Math.exp(-z)), y };
    });
    const fit = calibrationFit(timid);
    assert.ok(fit);
    close(fit.slope, 2, 0.05);
  });
  void it("degenerate input → null", () => {
    assert.equal(calibrationFit([]), null);
    assert.equal(
      calibrationFit([
        { p: 0.6, y: 1 },
        { p: 0.7, y: 1 },
      ]),
      null,
    );
  });
});

void describe("sharpness", () => {
  void it("histogram over the ten bins and the mean distance from 0.5", () => {
    const s = sharpness([
      { p: 0.5, y: 0 },
      { p: 0.9, y: 1 },
      { p: 0.1, y: 0 },
    ]);
    assert.equal(s.histogram.length, 10);
    assert.equal(s.histogram[5], 1);
    assert.equal(s.histogram[9], 1);
    assert.equal(s.histogram[1], 1);
    close(s.meanDistanceFromHalf, (0 + 0.4 + 0.4) / 3);
  });
});
