import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePromotion,
  PROMOTION_CRITERIA,
  PROMOTION_CRITERIA_VERSION,
  PROMOTION_LOOKS,
  type PromotionEvidence,
} from "./promotion-criteria.ts";

/** Evidence on which every threshold holds, at a chosen sample size. */
function passing(paired: number): PromotionEvidence {
  return {
    paired,
    pairedBrierDiff: -0.02,
    pairedBrierCi95: [-0.035, -0.005],
    shadowLogLoss: 0.6,
    legacyLogLoss: 0.62,
    subgroups: [
      { n: 40, shadowBrier: 0.2, legacyBrier: 0.21 },
      { n: 40, shadowBrier: 0.19, legacyBrier: 0.2 },
    ],
    shadowCalibrationError: 500,
    legacyCalibrationError: 700,
  };
}

void describe("promotion criteria — two looks, the first a checkpoint (option (a), D-134 amendment)", () => {
  void it("is versioned 2026-11-05.1 and keeps every threshold of 2026-11-03.1", () => {
    assert.equal(PROMOTION_CRITERIA_VERSION, "2026-11-05.1");
    assert.equal(PROMOTION_CRITERIA.minPairedGames, 120);
    assert.equal(PROMOTION_CRITERIA.minBrierImprovement, 0.005);
    assert.equal(PROMOTION_CRITERIA.intervalMustExcludeZero, true);
    assert.equal(PROMOTION_CRITERIA.maxLogLossRegression, 0);
    assert.equal(PROMOTION_CRITERIA.maxSubgroupRegression, 0.01);
    assert.equal(PROMOTION_CRITERIA.minSubgroupGames, 20);
    assert.deepEqual(
      PROMOTION_LOOKS.map((l) => [l.name, l.minPairedGames, l.decides]),
      [
        ["first look", 120, false],
        ["second look", 260, true],
      ],
    );
  });

  void it("below the first look: collecting, nothing decided", () => {
    const s = evaluatePromotion(passing(3));
    assert.equal(s.version, "2026-11-05.1");
    assert.equal(s.look.name, "collecting");
    assert.equal(s.look.decides, false);
    assert.equal(s.allMet, false, "criterion 1 fails at n = 3");
    assert.equal(s.promotable, false);
  });

  void it("at the first look every criterion can hold and still not propose promotion", () => {
    const s = evaluatePromotion(passing(130));
    assert.equal(s.look.name, "first look");
    assert.equal(s.look.decides, false);
    assert.equal(s.allMet, true);
    assert.equal(s.promotable, false, "120 is a checkpoint, not a decision");
  });

  void it("at the second look the same thresholds decide", () => {
    const s = evaluatePromotion(passing(260));
    assert.equal(s.look.name, "second look");
    assert.equal(s.look.decides, true);
    assert.equal(s.allMet, true);
    assert.equal(s.promotable, true);
  });

  void it("a failed threshold at the second look still does not promote", () => {
    const s = evaluatePromotion({ ...passing(300), pairedBrierCi95: [-0.03, 0.002] });
    assert.equal(s.look.name, "second look");
    assert.equal(s.allMet, false);
    assert.equal(s.promotable, false);
  });
});
