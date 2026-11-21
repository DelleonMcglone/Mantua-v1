import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import {
  closingCoverage,
  evCoverage,
  fitScale,
  tailRatio,
  widthVsError,
  type CheckRow,
} from "./checks.ts";
import { normal } from "./rng.ts";

/** Rows whose move to the close is N(0, (trueScale·σᵢ)² + σ꜀²): the known answer is trueScale. */
function rows(n: number, trueScale: number, seed: number): CheckRow[] {
  const r = seededRandom(seed);
  return Array.from({ length: n }, (_, i) => {
    const sdI = 0.02 + r() * 0.08;
    const sdClose = 0.01 + r() * 0.03;
    const z = (r() - 0.5) * 2;
    const zClose = z + Math.sqrt((trueScale * sdI) ** 2 + sdClose ** 2) * normal(r);
    const q = (k: number): [number, number] => [z - k * sdI, z + k * sdI];
    return {
      gameId: String(i),
      season: 2025,
      decision: "t24",
      z,
      q: { "50": q(0.6745), "80": q(1.2816), "95": q(1.96) },
      sdI,
      zClose,
      sdClose,
      sdMove: 0,
      y: r() < 1 / (1 + Math.exp(-z)) ? 1 : 0,
    };
  });
}

void describe("out-of-sample checks (Task 015, synthetic known answers)", () => {
  void it("recovers the true width scale factor", () => {
    assert.ok(Math.abs((fitScale(rows(3000, 3, 1)) ?? 0) - 3) < 0.25);
    assert.ok(Math.abs((fitScale(rows(3000, 1, 2)) ?? 0) - 1) < 0.15);
  });
  void it("correctly sized intervals cover the close as expected once its noise is allowed for", () => {
    for (const c of closingCoverage(rows(4000, 1, 3))) {
      assert.ok(c.observed !== null && c.expectedWithAllowance !== null);
      assert.ok(
        Math.abs(c.observed - c.expectedWithAllowance) < 0.03,
        `${c.level}: ${String(c.observed)} vs ${String(c.expectedWithAllowance)}`,
      );
    }
  });
  void it("too-narrow intervals under-cover; the fitted factor restores coverage", () => {
    const rs = rows(4000, 3, 4);
    const raw = closingCoverage(rs).find((c) => c.level === "80");
    const s = fitScale(rs) ?? 1;
    const fixed = closingCoverage(rs, s).find((c) => c.level === "80");
    assert.ok((raw?.observed ?? 1) < (raw?.expectedWithAllowance ?? 0) - 0.1);
    assert.ok(Math.abs((fixed?.observed ?? 0) - (fixed?.expectedWithAllowance ?? 1)) < 0.03);
  });
  void it("a normal move has tail ratio near 0.674", () => {
    const r = seededRandom(7);
    const flat = rows(4000, 1, 7).map((x) => ({ ...x, zClose: x.z + 0.05 * normal(r) }));
    assert.ok(Math.abs((tailRatio(flat) ?? 0) - 0.674) < 0.03);
  });
  void it("width vs error: widest − narrowest third's error, with a CI, and the error by third", () => {
    const w = widthVsError(rows(600, 1, 5));
    assert.equal(w.n, 600);
    const g = w.widestMinusNarrowest ?? NaN;
    const c = w.widestMinusNarrowestCi;
    assert.ok(c && c.lo <= g && g <= c.hi);
    assert.deepEqual(
      w.byTertile.map((t) => t.tertile),
      ["narrowest", "middle", "widest"],
    );
  });
  void it("EV coverage: nothing to measure is said, not invented; a calibrated set is inside", () => {
    assert.equal(evCoverage([]).note, "no settled contracts with stored books yet");
    const r = seededRandom(6);
    const es = Array.from({ length: 500 }, () => {
      const p = 0.3 + r() * 0.4;
      return {
        payout: p,
        central: p - 0.5,
        low: p - 0.52,
        high: p - 0.48,
        realized: (r() < p ? 1 : 0) - 0.5,
      };
    });
    assert.equal(evCoverage(es).inside95, true);
  });
});
