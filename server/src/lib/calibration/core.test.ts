import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  auc,
  baseRate,
  brier,
  logLoss,
  logLossDetail,
  LOG_LOSS_EPS,
  lossBrier,
  lossLog,
  pairedLosses,
  scoreSet,
  skillScore,
  type Pair,
} from "./scores.ts";
import { murphyBinned, murphyExact } from "./decomposition.ts";
import { seededRandom } from "./random.ts";

const close = (a: number | null | undefined, b: number, eps = 1e-6) => {
  assert.ok(a !== null && a !== undefined && Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};
const P = [
  { p: 0.8, y: 1 as const },
  { p: 0.3, y: 0 as const },
  { p: 0.6, y: 0 as const },
];

void describe("scores (Task 006, hand-computed)", () => {
  void it("Brier and per-game losses", () => {
    close(brier(P), (0.04 + 0.09 + 0.36) / 3, 1e-12);
    close(lossBrier(0.8, 1), 0.04, 1e-12);
    close(lossLog(0.8, 1), -Math.log(0.8), 1e-12);
  });
  void it("log loss with ε = 1e-6 clipping, and the clipped forecasts counted, never hidden", () => {
    close(logLoss(P), -(Math.log(0.8) + Math.log(0.7) + Math.log(0.4)) / 3, 1e-12);
    assert.equal(LOG_LOSS_EPS, 1e-6);
    const d = logLossDetail([
      { p: 1, y: 0 },
      { p: 0, y: 0 },
      { p: 0.5, y: 1 },
    ]);
    assert.equal(d.clipped, 2);
    close(d.value, (-Math.log(1e-6) + -Math.log(1 - 1e-6) + Math.log(2)) / 3, 1e-9);
  });
  void it("skill against a reference; the base-rate forecaster; empty input is null", () => {
    close(skillScore(0.2, 0.25), 0.2, 1e-12);
    assert.equal(skillScore(0.2, 0), null);
    close(baseRate([1, 1, 0, 1]), 0.75, 1e-12);
    assert.equal(brier([]), null);
    assert.deepEqual(scoreSet([]), { n: 0, brier: null, logLoss: null });
  });
  void it("AUC = share of (positive, negative) pairs ranked correctly; ties count half", () => {
    close(
      auc([
        { p: 0.1, y: 0 },
        { p: 0.4, y: 0 },
        { p: 0.35, y: 1 },
        { p: 0.8, y: 1 },
      ]),
      0.75,
      1e-12,
    );
    close(
      auc([
        { p: 0.5, y: 0 },
        { p: 0.5, y: 1 },
      ]),
      0.5,
      1e-12,
    );
    assert.equal(auc([{ p: 0.5, y: 1 }]), null);
  });
  void it("paired per-game losses, model − reference", () => {
    const d = pairedLosses([{ pModel: 0.8, pMarket: 0.7, y: 1 }]);
    close(d[0]?.brier, 0.04 - 0.09, 1e-12);
  });
});

void describe("Murphy decomposition", () => {
  const rnd = seededRandom(3);
  const pairs = Array.from({ length: 500 }, (): Pair => {
    const p = Math.round(rnd() * 20) / 20;
    return { p, y: rnd() < p ? 1 : 0 };
  });
  void it("exact: reliability − resolution + uncertainty = Brier on distinct-value bins", () => {
    const d = murphyExact(pairs);
    assert.ok(d);
    close(d.reliability - d.resolution + d.uncertainty, brier(pairs) ?? Number.NaN, 1e-12);
  });
  void it("binned (10 fixed bins): the identity holds with the two within-bin terms (Stephenson 2008)", () => {
    const d = murphyBinned(pairs, "fixed", 10);
    assert.ok(d);
    close(
      d.reliability - d.resolution + d.uncertainty + d.withinBinVariance - d.withinBinCovariance,
      brier(pairs) ?? Number.NaN,
      1e-12,
    );
  });
  void it("hand example: two forecasts of 0.5 and 0.9, outcomes 0 and 1", () => {
    const d = murphyExact([
      { p: 0.5, y: 0 },
      { p: 0.9, y: 1 },
    ]);
    assert.ok(d);
    close(d.reliability, (0.25 + 0.01) / 2, 1e-12);
    close(d.resolution, 0.25, 1e-12);
    close(d.uncertainty, 0.25, 1e-12);
  });
});
