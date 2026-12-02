import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { predictLogit, ridgeLogistic } from "./ridge.ts";

// Synthetic: y ~ Bernoulli(σ(0.3 + 1.5·x1 − 0.8·x2)) on a deterministic grid with expected counts.
const rows: { x: number[]; y: 0 | 1 }[] = [];
for (let i = -10; i <= 10; i += 1) {
  for (let j = -10; j <= 10; j += 1) {
    const x1 = i / 10;
    const x2 = j / 10;
    const p = 1 / (1 + Math.exp(-(0.3 + 1.5 * x1 - 0.8 * x2)));
    for (let k = 0; k < 20; k += 1)
      rows.push({ x: [1, x1, x2], y: k < Math.round(p * 20) ? 1 : 0 });
  }
}

void describe("ridgeLogistic (Task 004)", () => {
  void it("with a tiny penalty recovers the generating coefficients", () => {
    const fit = ridgeLogistic(rows, { lambda: 1e-6, unpenalized: [0] });
    assert.ok(fit);
    assert.ok(Math.abs(fit.beta[0] - 0.3) < 0.03, String(fit.beta));
    assert.ok(Math.abs(fit.beta[1] - 1.5) < 0.05);
    assert.ok(Math.abs(fit.beta[2] + 0.8) < 0.05);
  });
  void it("a large penalty shrinks the penalised coefficients toward 0 and leaves the intercept free", () => {
    const fit = ridgeLogistic(rows, { lambda: 1e6, unpenalized: [0] });
    assert.ok(fit);
    assert.ok(Math.abs(fit.beta[1]) < 0.01 && Math.abs(fit.beta[2]) < 0.01);
    assert.ok(Math.abs(fit.beta[0] - 0.3) < 0.1);
  });
  void it("an offset enters with weight 1 and is not fitted", () => {
    const withOffset = rows.map((r) => ({ ...r, offset: 1.5 * r.x[1] }));
    const fit = ridgeLogistic(
      withOffset.map((r) => ({ x: [r.x[0], r.x[2]], y: r.y, offset: r.offset })),
      { lambda: 1e-6, unpenalized: [0] },
    );
    assert.ok(fit);
    assert.ok(Math.abs(fit.beta[1] + 0.8) < 0.05);
    assert.ok(
      Math.abs(predictLogit(fit.beta, [1, 0.5], 0.75) - (fit.beta[0] + fit.beta[1] * 0.5 + 0.75)) <
        1e-12,
    );
  });
  void it("all-one outcomes or no rows → null", () => {
    assert.equal(ridgeLogistic([], { lambda: 1, unpenalized: [] }), null);
    assert.equal(
      ridgeLogistic(
        [
          { x: [1], y: 1 },
          { x: [1], y: 1 },
        ],
        { lambda: 1, unpenalized: [] },
      ),
      null,
    );
  });
});
