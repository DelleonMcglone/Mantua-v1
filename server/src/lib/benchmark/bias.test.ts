import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bucketBias, FAVOURITE_BANDS_LABELS, promotionVerdict, slopeCi } from "./bias.ts";
import type { ScoredGame } from "./harness.ts";

const K = Date.parse("2025-09-07T17:00:00Z");
const sg = (id: string, pModel: number, pMarket: number, y: 0 | 1): ScoredGame => ({
  gameId: id,
  season: 2025,
  week: 1,
  seasonType: "REG",
  kickoffMs: K,
  neutral: false,
  decisionMs: K - 3_600_000,
  pModel,
  pMarket,
  y,
  modelAsOf: K - 3_600_000,
  marketAsOf: K - 3_600_000,
});
// 40 games, market favourite always home at 0.75 (70–80 band); model says 0.60; favourite wins 30/40.
const games: ScoredGame[] = Array.from({ length: 40 }, (_, i) =>
  sg(`g${String(i)}`, 0.6, 0.75, i < 30 ? 1 : 0),
);

void describe("bucketBias (Task 003)", () => {
  const b = bucketBias(games, 7);
  void it("one row per band, with the three means and two gaps, each gap with a seeded bootstrap CI", () => {
    assert.deepEqual(
      b.map((x) => x.band),
      [...FAVOURITE_BANDS_LABELS],
    );
    const r = b[2];
    assert.ok(r);
    assert.equal(r.n, 40);
    assert.ok(Math.abs(r.meanModelFav - 0.6) < 1e-9);
    assert.ok(Math.abs(r.meanMarketFav - 0.75) < 1e-9);
    assert.ok(Math.abs(r.actualFavRate - 0.75) < 1e-9);
    assert.ok(Math.abs(r.modelMinusActual.mean - -0.15) < 1e-9);
    assert.ok(Math.abs(r.modelMinusMarket.mean - -0.15) < 1e-9);
    assert.ok(
      r.modelMinusActual.ci95 && r.modelMinusActual.ci95.hi < 0,
      "under-rating is significant on 40 games",
    );
    assert.ok(Math.abs(r.marketMinusActual.mean) < 1e-9); // the market was exactly calibrated here
    assert.deepEqual(bucketBias(games, 7)[2], r); // seeded → reproducible
  });
  void it("an empty band has n 0 and no interval", () => {
    const r = b[3];
    assert.ok(r);
    assert.equal(r.n, 0);
    assert.equal(r.modelMinusActual.ci95, null);
  });
});

void describe("slopeCi", () => {
  void it("a calibrated sample has a slope interval that includes 1; a timid one does not", () => {
    const calibrated: { p: number; y: 0 | 1 }[] = [];
    const timid: { p: number; y: 0 | 1 }[] = [];
    for (let i = 1; i <= 99; i += 1) {
      const p = i / 100;
      for (let k = 0; k < 30; k += 1) {
        const y: 0 | 1 = k < Math.round(p * 30) ? 1 : 0;
        calibrated.push({ p, y });
        const z = Math.log(p / (1 - p)) / 2;
        timid.push({ p: 1 / (1 + Math.exp(-z)), y });
      }
    }
    const c = slopeCi(calibrated, 7, 200);
    assert.ok(c && c.lo <= 1 && 1 <= c.hi, JSON.stringify(c));
    const t = slopeCi(timid, 7, 200);
    assert.ok(t && t.lo > 1.5, JSON.stringify(t));
  });
  void it("null when the fit is degenerate", () => {
    assert.equal(slopeCi([{ p: 0.6, y: 1 }], 7, 50), null);
  });
});

void describe("promotionVerdict", () => {
  const ok = { lo: -0.01, hi: 0.01 };
  void it("ready only when slope CI includes 1, every bucket gap CI includes 0, and Brier/log loss are not worse", () => {
    const v = promotionVerdict({
      slopeCi: { lo: 0.9, hi: 1.1 },
      bucketGapCis: [ok, ok, ok, ok],
      brierDiffCi: { lo: -0.01, hi: 0.002 },
      logLossDiffCi: { lo: -0.02, hi: 0.001 },
    });
    assert.equal(v.ready, true);
    assert.deepEqual(v.failed, []);
  });
  void it("names every failed condition", () => {
    const v = promotionVerdict({
      slopeCi: { lo: 1.2, hi: 1.6 },
      bucketGapCis: [ok, ok, { lo: -0.2, hi: -0.05 }, null],
      brierDiffCi: { lo: 0.001, hi: 0.01 },
      logLossDiffCi: null,
    });
    assert.equal(v.ready, false);
    assert.deepEqual(v.failed, [
      "slope CI excludes 1",
      "bucket 70–80 gap CI excludes 0",
      "bucket 80+ has no interval",
      "Brier not better or equal (CI above 0)",
      "log loss has no interval",
    ]);
  });
});
