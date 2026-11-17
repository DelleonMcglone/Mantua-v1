import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bootstrapMeanCi } from "../calibration/bootstrap.ts";
import { dieboldMariano, significance, verdictFrom } from "./significance.ts";
import { seededRandom } from "../calibration/random.ts";

const close = (a: number, b: number, eps = 1e-4) => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};
const diffs = [-0.1, 0.1, -0.2, 0.0];

void describe("seededRandom (exact 32-bit, Task 004 fix)", () => {
  void it("is uniform and does not cycle: 200,000 draws, every decile within 2% of 20,000, nearly all distinct", () => {
    const r = seededRandom(20261116);
    const bins = Array.from({ length: 10 }, () => 0);
    const seen = new Set<number>();
    for (let i = 0; i < 200_000; i += 1) {
      const x = r();
      bins[Math.min(9, Math.floor(x * 10))] += 1;
      seen.add(x);
    }
    for (const b of bins) assert.ok(Math.abs(b - 20_000) < 400, String(bins));
    assert.ok(seen.size > 199_000, String(seen.size));
  });
  void it("pins the first values for the default seed (reproducible across runs and machines)", () => {
    const r = seededRandom(1);
    assert.deepEqual(
      [r(), r()].map((x) => Number(x.toFixed(10))),
      [0.6270739406, 0.0027357212],
    );
  });
});

void describe("seededRandom", () => {
  void it("is deterministic for a seed and differs across seeds", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const c = seededRandom(8);
    const sa = [a(), a(), a()];
    assert.deepEqual(sa, [b(), b(), b()]);
    assert.notDeepEqual(sa, [c(), c(), c()]);
    assert.ok(sa.every((x) => x >= 0 && x < 1));
  });
});

void describe("bootstrapMeanCi (Task 002)", () => {
  void it("mean is exact, the interval brackets it, and the same seed reproduces it", () => {
    const r1 = bootstrapMeanCi(diffs, { resamples: 500, seed: 1 });
    const r2 = bootstrapMeanCi(diffs, { resamples: 500, seed: 1 });
    assert.ok(r1);
    close(r1.mean, -0.05, 1e-12);
    assert.ok(r1.lo <= r1.mean && r1.mean <= r1.hi);
    assert.deepEqual(r1, r2);
    const wide = Array.from({ length: 50 }, (_, i) => ((i * 37) % 50) / 100 - 0.25);
    assert.notDeepEqual(
      bootstrapMeanCi(wide, { resamples: 500, seed: 1 }),
      bootstrapMeanCi(wide, { resamples: 500, seed: 2 }),
    );
  });
  void it("a constant sample has a degenerate interval; an empty sample has none", () => {
    const r = bootstrapMeanCi([0.2, 0.2, 0.2], { resamples: 50, seed: 3 });
    assert.ok(r);
    close(r.lo, 0.2, 1e-12);
    close(r.hi, 0.2, 1e-12);
    assert.equal(bootstrapMeanCi([], { resamples: 50, seed: 3 }), null);
  });
});

void describe("dieboldMariano (lag 0 = paired t-test on loss differences)", () => {
  void it("hand-computed statistic and two-sided normal p-value", () => {
    const dm = dieboldMariano(diffs);
    assert.ok(dm);
    // mean −0.05; sample sd √(0.05/3) = 0.129099; se = sd/√4 = 0.0645497; t = −0.774597
    close(dm.statistic, -0.774597);
    close(dm.pValue, 0.43858, 1e-3);
    assert.equal(dm.n, 4);
  });
  void it("needs at least two games with some variance", () => {
    assert.equal(dieboldMariano([0.1]), null);
    assert.equal(dieboldMariano([0.1, 0.1]), null);
  });
});

void describe("verdict", () => {
  void it("comes only from the interval", () => {
    assert.equal(verdictFrom({ lo: -0.02, hi: -0.001 }), "beats market");
    assert.equal(verdictFrom({ lo: 0.001, hi: 0.02 }), "worse than market");
    assert.equal(verdictFrom({ lo: -0.01, hi: 0.01 }), "indistinguishable from market");
    assert.equal(verdictFrom(null), "no verdict (no interval)");
  });
  void it("significance() bundles Brier and log-loss differences with the verdict on Brier", () => {
    const s = significance(
      [
        { brier: -0.1, logLoss: -0.2 },
        { brier: -0.12, logLoss: -0.1 },
        { brier: -0.08, logLoss: -0.15 },
        { brier: -0.11, logLoss: -0.12 },
      ],
      11,
    );
    assert.equal(s.verdict, "beats market");
    close(s.brier.mean ?? Number.NaN, -0.1025, 1e-12);
    assert.ok(s.logLoss.ci95 && s.logLoss.ci95.hi < 0);
    assert.ok(s.brier.dm && s.brier.dm.pValue < 0.05);
  });
});
