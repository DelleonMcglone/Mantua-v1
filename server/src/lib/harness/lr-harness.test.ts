import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { seededRandom } from "../calibration/random.ts";
import { anchored, fitBeta, runLrHarness, type LrRow } from "./lr-harness.ts";

/** Synthetic games where the true probability is the market moved by `truth` × ℓ. */
function synth(truth: number, n: number, seed: number): LrRow[] {
  const rnd = seededRandom(seed);
  return Array.from({ length: n }, (_, i) => {
    const pMarket = 0.3 + 0.4 * rnd();
    const logLr = (rnd() - 0.5) * 2;
    const p = anchored(pMarket, logLr, truth);
    const week = Math.floor(i / 16);
    return {
      gameId: `g${String(i)}`,
      season: 2024,
      block: week,
      cluster: `2024-${String(week)}`,
      pMarket,
      logLr,
      y: rnd() < p ? 1 : 0,
    };
  });
}

void describe("market-anchored likelihood-ratio harness (Track C6)", () => {
  void it("gives the market back with no evidence", () => {
    assert.ok(Math.abs(anchored(0.6, 0, 3) - 0.6) < 1e-12);
    assert.equal(fitBeta([]), 0);
  });

  void it("recovers useful evidence out of sample, and the ridge keeps noise near the market", () => {
    const real = runLrHarness(synth(1, 3200, 7), { ridge: 0.001, resamples: 300 });
    assert.equal(real.status, "shadow");
    const last = real.folds.at(-1)?.beta ?? 0;
    assert.ok(last > 0.7 && last < 1.3, `beta ${String(last)}`);
    assert.ok(real.difference && real.difference.hi < 0, JSON.stringify(real.difference));

    const noise = runLrHarness(synth(0, 3200, 8), { ridge: 1, resamples: 300 });
    assert.ok(Math.abs(noise.folds.at(-1)?.beta ?? 1) < 0.1);
  });

  void it("is chronological: a fold never trains on its own or later blocks", () => {
    const r = runLrHarness(synth(1, 160, 9), { minTrainBlocks: 2, resamples: 50 });
    for (const f of r.folds) assert.equal(f.trainRows, f.block * 16);
    assert.equal(r.scored, 160 - 32);
  });

  void it("refuses the vault", () => {
    const rows = synth(1, 20, 10).map((x) => ({ ...x, season: 2007 }));
    assert.throws(() => runLrHarness(rows), /vault/);
  });
});
