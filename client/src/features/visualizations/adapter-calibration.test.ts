/**
 * Task 119 — the calibration chart's data: bins as the tool flags them,
 * a matched Brier pair, and no direction unless the tool read one against
 * chance on a large enough sample.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { brierVerdict, calibrationAdapter } from "./adapter-calibration.ts";
import type { Calibration } from "./visualization-types-p1.ts";

const ctx = { steps: [] };
const bin = (
  fromBps: number,
  n: number,
  mean: number | null,
  hit: number | null,
  enough = false,
) => ({
  fromBps,
  toBps: fromBps + 1000,
  count: n,
  meanPredictedBps: mean,
  hitRateBps: hit,
  enough,
});
const result = (over: Record<string, unknown> = {}) => ({
  status: "ok",
  generatedAt: "2026-12-10T05:00:00.000Z",
  modelVersion: null,
  period: { from: "2026-11-01T18:00:00.000Z", to: "2026-12-06T18:00:00.000Z" },
  sample: { games: 56, matched: 56, pending: 3, minPerBand: 30, minToCompare: 100 },
  scores: {
    n: 56,
    mantuaBrier: 0.198,
    referenceBrier: 0.178,
    difference: { value: 0.02, lo: -0.01, hi: 0.05 },
    label: "too few to judge",
  },
  bins: [bin(5000, 0, null, null), bin(6000, 31, 6450, 6129, true), bin(7000, 5, 7400, 8000)],
  modelVersions: [{ version: "9f3c2a71b04de685", games: 56 }],
  ...over,
});

void describe("calibrationAdapter", () => {
  void it("keeps each band's count, position and whether it has enough", () => {
    const [v] = calibrationAdapter(result(), ctx) as Calibration[];
    assert.deepEqual(
      v.bins.map((b) => [b.fromBps, b.count, b.meanPredictedBps, b.hitRateBps, b.enough]),
      [
        [5000, 0, null, null, false],
        [6000, 31, 6450, 6129, true],
        [7000, 5, 7400, 8000, false],
      ],
    );
    assert.deepEqual(v.scores, {
      n: 56,
      mantuaBrier: 0.198,
      referenceBrier: 0.178,
      label: "too few to judge",
    });
    assert.equal(v.games, 56);
    assert.equal(v.period?.from, "2026-11-01T18:00:00.000Z");
    assert.deepEqual(v.versions, [{ version: "9f3c2a71b04de685", games: 56 }]);
    assert.match(v.notes[0] ?? "", /shadow models.* not included/);
  });

  void it("never calls a band full that is under the minimum, whatever the flag says", () => {
    const [v] = calibrationAdapter(
      result({ bins: [bin(6000, 5, 6400, 6000, true)] }),
      ctx,
    ) as Calibration[];
    assert.equal(v.bins[0]?.enough, false);
  });

  void it("draws no Brier pair without one, and nothing for a bad or empty result", () => {
    const [noPair] = calibrationAdapter(result({ scores: null }), ctx) as Calibration[];
    assert.equal(noPair.scores, null);
    const [outOfRange] = calibrationAdapter(
      result({ scores: { n: 56, mantuaBrier: 19.8, referenceBrier: 0.178 } }),
      ctx,
    ) as Calibration[];
    assert.equal(outOfRange.scores, null);
    assert.deepEqual(calibrationAdapter({ status: "insufficient_data", bins: [] }, ctx), []);
    assert.deepEqual(calibrationAdapter(result({ bins: [bin(5000, 0, null, null)] }), ctx), []);
    assert.deepEqual(calibrationAdapter(result({ sample: null }), ctx), []);
    // A band with forecasts but no position is left out, never drawn at zero.
    assert.deepEqual(calibrationAdapter(result({ bins: [bin(6000, 12, null, null)] }), ctx), []);
  });
});

void describe("brierVerdict", () => {
  const pair = (n: number, label: string | null, m = 0.15, r = 0.2) => {
    const [v] = calibrationAdapter(
      result({ scores: { n, mantuaBrier: m, referenceBrier: r, label } }),
      ctx,
    ) as Calibration[];
    return brierVerdict({ scores: v.scores, minToCompare: 100 }) ?? "";
  };

  void it("says only 'too few' under the minimum sample, whatever the label claims", () => {
    for (const label of ["too few to judge", "agent better", null]) {
      const text = pair(56, label);
      assert.match(text, /^Too few to compare: 56 games, and 100 are needed/);
      assert.doesNotMatch(text, /score is lower/);
    }
  });

  void it("names no direction for a difference chance alone produces", () => {
    const text = pair(150, "within the noise", 0.189, 0.19);
    assert.match(text, /^Over 150 games the difference .* neither is shown to be lower/);
  });

  void it("names a direction only when the tool did, and nothing about the future", () => {
    assert.match(pair(150, "agent worse"), /^The reference price's score is lower/);
    assert.match(
      pair(150, "agent better"),
      /^Mantua's score is lower .* says nothing about the next game/,
    );
    // No label, or one this chart does not know: the numbers, and no words.
    assert.equal(pair(150, null), "");
    assert.equal(pair(150, "above the market"), "");
    assert.equal(brierVerdict({ scores: null, minToCompare: 100 }), null);
  });
});
