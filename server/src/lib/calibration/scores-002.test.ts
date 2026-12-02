import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  accuracy,
  brier,
  brierSkillScore,
  logLoss,
  LOG_LOSS_EPS,
  pairedLosses,
} from "../calibration/scores.ts";

const close = (a: number | null, b: number, eps = 1e-9) => {
  assert.ok(a !== null && Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};
const pairs = [
  { p: 0.8, y: 1 as const },
  { p: 0.3, y: 0 as const },
  { p: 0.6, y: 0 as const },
];

void describe("metrics (Task 002, hand-computed)", () => {
  void it("Brier = mean (p − y)²", () => {
    close(brier(pairs), (0.04 + 0.09 + 0.36) / 3);
  });
  void it("log loss = −mean log of the probability given to what happened", () => {
    close(logLoss(pairs), -(Math.log(0.8) + Math.log(0.7) + Math.log(0.4)) / 3);
  });
  void it("log loss clips p to [ε, 1 − ε] with ε = 1e-6", () => {
    assert.equal(LOG_LOSS_EPS, 1e-6);
    close(logLoss([{ p: 1, y: 0 }]), -Math.log(1e-6), 1e-6);
    close(logLoss([{ p: 0, y: 1 }]), -Math.log(1e-6), 1e-6);
  });
  void it("accuracy: the side above 0.5 wins; p = 0.5 counts as a miss", () => {
    close(accuracy(pairs), 2 / 3);
    close(accuracy([{ p: 0.5, y: 1 }]), 0);
  });
  void it("empty input → null", () => {
    assert.equal(brier([]), null);
    assert.equal(logLoss([]), null);
    assert.equal(accuracy([]), null);
  });
  void it("Brier skill score = 1 − BS_model / BS_reference", () => {
    close(brierSkillScore(0.2, 0.25), 0.2);
    assert.equal(brierSkillScore(0.2, 0), null);
  });
  void it("paired losses per game: model − reference, both Brier and log loss", () => {
    const d = pairedLosses([{ pModel: 0.8, pMarket: 0.7, y: 1 }]);
    close(d[0]?.brier ?? null, 0.04 - 0.09);
    close(d[0]?.logLoss ?? null, -Math.log(0.8) + Math.log(0.7));
  });
});
