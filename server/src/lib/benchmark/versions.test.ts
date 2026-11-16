import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MODEL_VERSIONS, resolveVersion, V_CURRENT } from "./versions.ts";
import { declareThreeWaySplit } from "./oos.ts";

void describe("version registry (Task 003)", () => {
  void it("v_current is pinned to the pre-D-154 weights and never read from the live constants", () => {
    assert.deepEqual(V_CURRENT.overrides, { marginBpsPerPoint: 0, formGapBps: 2000 });
    assert.equal(V_CURRENT.calibrator, null);
    assert.equal(resolveVersion("v_current"), V_CURRENT);
  });
  void it("every candidate is named, has explicit weights, and the registry is frozen", () => {
    assert.deepEqual(Object.keys(MODEL_VERSIONS), [
      "v_current",
      "v_fix_structural",
      "v_fix_structural_platt",
      "v_fix_structural_beta",
      "v_fix_structural_isotonic",
    ]);
    assert.deepEqual(resolveVersion("v_fix_structural").overrides, {
      marginBpsPerPoint: 200,
      formGapBps: 1000,
    });
    assert.equal(resolveVersion("v_fix_structural_beta").calibrator, "beta");
    assert.throws(() => resolveVersion("v_nope"), /unknown model version/);
    assert.ok(Object.isFrozen(MODEL_VERSIONS));
    assert.throws(() => {
      (MODEL_VERSIONS as Record<string, unknown>)["v_current"] = {};
    });
  });
});

void describe("declareThreeWaySplit", () => {
  void it("train, calibration and test are pairwise disjoint and non-empty", () => {
    const s = declareThreeWaySplit([2020, 2021, 2022], [2023, 2024], [2025]);
    assert.deepEqual(s, {
      trainSeasons: [2020, 2021, 2022],
      calibrationSeasons: [2023, 2024],
      testSeasons: [2025],
    });
    assert.throws(() => declareThreeWaySplit([2020], [2020], [2025]), /overlap/);
    assert.throws(() => declareThreeWaySplit([2020], [2025], [2025]), /overlap/);
    assert.throws(() => declareThreeWaySplit([2020], [], [2025]), /calibration/);
  });
});
