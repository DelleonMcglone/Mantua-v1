import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reliabilityBins, wilson, calibrationErrors, MIN_BIN_N, histogram } from "./reliability.ts";
import { calibrationFit } from "./logistic.ts";
import { spiegelhalter, normalCdf } from "./spiegelhalter.ts";
import { bootstrapMeanCi, bootstrapStatCi } from "./bootstrap.ts";

const close = (a: number | null | undefined, b: number, eps = 1e-6) => {
  assert.ok(a !== null && a !== undefined && Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};

void describe("reliability", () => {
  void it("Wilson interval, hand-checked", () => {
    const w = wilson(8, 10);
    close(w?.lo, 0.490162);
    close(w?.hi, 0.943318);
    close(wilson(0, 5)?.lo, 0);
    close(wilson(5, 5)?.hi, 1);
    assert.equal(wilson(0, 0), null);
  });
  const pairs = [
    { p: 0.05, y: 0 as const },
    { p: 0.55, y: 1 as const },
    { p: 0.58, y: 0 as const },
    { p: 0.95, y: 1 as const },
    { p: 1, y: 1 as const },
  ];
  void it("fixed bins: ten, empty bins kept and shown, p = 1 in the last", () => {
    const b = reliabilityBins(pairs, "fixed", 10);
    assert.equal(b.length, 10);
    assert.deepEqual(
      b.map((x) => x.n),
      [1, 0, 0, 0, 0, 2, 0, 0, 0, 2],
    );
    assert.equal(b[3].meanP, null);
    assert.equal(b[3].ci, null);
    close(b[5].meanP, 0.565, 1e-12);
    assert.equal(b[5].small, true);
    assert.equal(MIN_BIN_N, 10);
  });
  void it("quantile bins: equal counts, no empty bins", () => {
    const b = reliabilityBins(pairs, "quantile", 5);
    assert.deepEqual(
      b.map((x) => x.n),
      [1, 1, 1, 1, 1],
    );
  });
  void it("ECE is count-weighted; MCE uses only bins with at least MIN_BIN_N games", () => {
    const e = calibrationErrors(reliabilityBins(pairs, "fixed", 10));
    close(e.ece, (0.05 + 2 * 0.065 + 2 * 0.025) / 5, 1e-12);
    assert.equal(e.mce, null); // every bin is below 10 games
    assert.equal(e.smallBins, 3);
  });
  void it("histogram counts forecasts per fixed bin (sharpness)", () => {
    assert.deepEqual(histogram(pairs, 10), [1, 0, 0, 0, 0, 2, 0, 0, 0, 2]);
  });
});

void describe("calibration slope and intercept", () => {
  const data: { p: number; y: 0 | 1 }[] = [];
  for (let i = 1; i <= 99; i += 1) {
    const q = i / 100;
    const truth = 1 / (1 + Math.exp(-(0.3 + 0.5 * Math.log(q / (1 - q)))));
    for (let k = 0; k < 60; k += 1) data.push({ p: q, y: k < Math.round(truth * 60) ? 1 : 0 });
  }
  void it("recovers a known miscalibration (slope 0.5 = overconfident, intercept 0.3) with Fisher intervals", () => {
    const f = calibrationFit(data);
    assert.ok(f);
    close(f.slope, 0.5, 0.03);
    close(f.intercept, 0.3, 0.03);
    assert.ok(f.slopeCi[0] < f.slope && f.slope < f.slopeCi[1] && f.slopeCi[1] < 1);
  });
  void it("degenerate input (one outcome, or separable) → null", () => {
    assert.equal(
      calibrationFit([
        { p: 0.6, y: 1 },
        { p: 0.7, y: 1 },
      ]),
      null,
    );
    assert.equal(
      calibrationFit([
        { p: 0.2, y: 0 },
        { p: 0.8, y: 1 },
      ]),
      null,
    );
  });
});

void describe("Spiegelhalter's z-test", () => {
  void it("hand-checked statistic and p-value", () => {
    const s = spiegelhalter([
      { p: 0.2, y: 0 },
      { p: 0.2, y: 1 },
      { p: 0.7, y: 1 },
      { p: 0.7, y: 1 },
      { p: 0.7, y: 0 },
    ]);
    assert.ok(s);
    close(s.z, 0.860663);
    close(s.p, 0.389424, 1e-4);
    close(normalCdf(1.959964), 0.975, 1e-4);
  });
  void it("all forecasts at 0.5 carry no information to test → null", () => {
    assert.equal(
      spiegelhalter([
        { p: 0.5, y: 1 },
        { p: 0.5, y: 0 },
      ]),
      null,
    );
  });
});

void describe("bootstrap (seeded)", () => {
  void it("mean CI brackets the mean and reproduces for a seed", () => {
    const xs = Array.from({ length: 50 }, (_, i) => ((i * 37) % 50) / 100);
    const a = bootstrapMeanCi(xs, { seed: 1, resamples: 500 });
    assert.ok(a && a.lo <= a.mean && a.mean <= a.hi);
    assert.deepEqual(a, bootstrapMeanCi(xs, { seed: 1, resamples: 500 }));
  });
  void it("any statistic: resample game indexes, percentile interval over the resamples that produced a value", () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const ci = bootstrapStatCi(
      xs.length,
      (idx) => idx.reduce((s, i) => s + xs[i], 0) / idx.length,
      { seed: 5, resamples: 400 },
    );
    assert.ok(ci && ci.lo < 5.5 && ci.hi > 5.5);
    assert.equal(
      bootstrapStatCi(10, () => null, { seed: 5, resamples: 50 }),
      null,
    );
  });
});
