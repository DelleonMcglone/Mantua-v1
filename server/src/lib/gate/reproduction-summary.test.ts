/**
 * Task 011 — the vault reproduction's differences, classified: the models
 * with a raw (non-q) difference are "not reproduced"; a q-value that moved
 * only because another p-value in its BH family moved is counted apart; a
 * changed verdict or segment reading is counted on its own.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reproductionSummary } from "./reproduction-summary.ts";

const run = {
  lines: [{ model: "elo" }, { model: "efficiency" }],
  segmentMap: [{ model: "elo" }, { model: "efficiency" }],
};

describe("reproductionSummary", () => {
  it("names the models with raw differences and counts re-ranked q-values apart", () => {
    const s = reproductionSummary(
      [
        "lines.1.gain.logLoss.mean: 1 vs 2",
        "lines.1.adjusted.q.gain: 0.5 vs 0.6",
        "segmentMap.1.gain.p: 0.3 vs 0.4",
        "segmentMap.0.gain.q: 0.9 vs 0.91",
      ],
      run,
    );
    assert.deepEqual(s, {
      differences: 4,
      notReproduced: ["efficiency"],
      qOnly: 1,
      verdictChanged: 0,
    });
  });

  it("counts a changed verdict or reading", () => {
    const s = reproductionSummary(
      ["lines.0.adjusted.verdict: a vs b", "segmentMap.0.reading: — vs model adds"],
      run,
    );
    assert.equal(s.verdictChanged, 2);
    assert.deepEqual(s.notReproduced, ["elo"]);
  });
});
