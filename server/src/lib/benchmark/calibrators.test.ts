import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fitCalibrator, isotonicFit } from "./calibrators.ts";
import { type Pair } from "../calibration/scores.ts";

const close = (a: number, b: number, eps: number) => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)} (±${String(eps)})`);
};
// Synthetic data with a KNOWN miscalibration: true p = σ(2·logit q + 0.3) where q is what the model says.
const truth = (q: number) => 1 / (1 + Math.exp(-(2 * Math.log(q / (1 - q)) + 0.3)));
const data: Pair[] = [];
for (let i = 1; i <= 99; i += 1) {
  const q = i / 100;
  for (let k = 0; k < 40; k += 1) data.push({ p: q, y: k < Math.round(truth(q) * 40) ? 1 : 0 });
}

void describe("calibrators recover a known miscalibration (Task 003)", () => {
  void it("Platt: slope ≈ 2, intercept ≈ 0.3", () => {
    const c = fitCalibrator("platt", data);
    assert.ok(c);
    close(c.params["slope"] ?? 0, 2, 0.08);
    close(c.params["intercept"] ?? 0, 0.3, 0.08);
    close(c.apply(0.7), truth(0.7), 0.02);
  });
  void it("beta: recovers the same stretch (a ≈ b ≈ 2, c ≈ 0.3) and maps 0.5 near truth(0.5)", () => {
    const c = fitCalibrator("beta", data);
    assert.ok(c);
    close(c.params["a"] ?? 0, 2, 0.15);
    close(c.params["b"] ?? 0, 2, 0.15);
    close(c.apply(0.5), truth(0.5), 0.02);
    close(c.apply(0.9), truth(0.9), 0.02);
  });
  void it("isotonic: monotone step function close to the truth where data is dense", () => {
    const c = fitCalibrator("isotonic", data);
    assert.ok(c);
    close(c.apply(0.7), truth(0.7), 0.05);
    close(c.apply(0.3), truth(0.3), 0.05);
    assert.ok(c.apply(0.8) >= c.apply(0.6));
    assert.equal(c.name, "isotonic");
  });
  void it("isotonicFit pools adjacent violators (PAV) on a hand example", () => {
    const fit = isotonicFit([
      { p: 0.1, y: 1 },
      { p: 0.2, y: 0 },
      { p: 0.3, y: 0 },
      { p: 0.4, y: 1 },
    ]);
    // means by p: 1, 0, 0, 1 → PAV pools the first three into one block of 1/3; two steps remain.
    assert.deepEqual(
      fit.map((s) => [s.fromP, Number(s.value.toFixed(4))]),
      [
        [0.1, 0.3333],
        [0.4, 1],
      ],
    );
  });
  void it("degenerate input → null for every method", () => {
    for (const m of ["platt", "beta", "isotonic"] as const)
      assert.equal(fitCalibrator(m, [{ p: 0.5, y: 1 }]), null);
  });
});
