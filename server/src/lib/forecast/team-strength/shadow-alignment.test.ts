import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALIGNMENT_WINDOW_HOURS,
  alignmentSummary,
  gapHoursBetween,
  isAligned,
} from "./shadow-alignment.ts";

void describe("shadow pairing alignment (Task 088)", () => {
  void it("gap is shadow minus legacy in hours, two decimals, positive when legacy is older", () => {
    const shadow = new Date("2026-11-08T17:30:00Z");
    assert.equal(gapHoursBetween(shadow, new Date("2026-11-08T16:00:00Z")), 1.5);
    assert.equal(gapHoursBetween(shadow, new Date("2026-11-08T17:40:00Z")), -0.17);
    assert.equal(gapHoursBetween(shadow, new Date("2026-11-07T11:30:00Z")), 30);
  });

  void it("a pair is aligned inside its checkpoint's window in either direction, never for an unknown checkpoint", () => {
    assert.equal(ALIGNMENT_WINDOW_HOURS.t1, 2);
    assert.equal(ALIGNMENT_WINDOW_HOURS.t24, 6);
    assert.equal(isAligned({ checkpoint: "t1", gapHours: 2 }), true);
    assert.equal(isAligned({ checkpoint: "t1", gapHours: -1.9 }), true);
    assert.equal(isAligned({ checkpoint: "t1", gapHours: 2.01 }), false);
    assert.equal(isAligned({ checkpoint: "t24", gapHours: 5.5 }), true);
    assert.equal(isAligned({ checkpoint: "t24", gapHours: 30 }), false);
    assert.equal(isAligned({ checkpoint: null, gapHours: 0 }), false);
    assert.equal(isAligned({ checkpoint: "open", gapHours: 0 }), false);
  });

  void it("summarises pairs per checkpoint with the window, the aligned count and the gap quantiles", () => {
    const lines = alignmentSummary([
      { checkpoint: "t1", gapHours: 1 },
      { checkpoint: "t1", gapHours: 7.5 },
      { checkpoint: "t1", gapHours: 9 },
      { checkpoint: "t24", gapHours: 30 },
      { checkpoint: null, gapHours: 0 },
    ]);
    assert.deepEqual(lines, [
      {
        checkpoint: "t1",
        pairs: 3,
        aligned: 1,
        windowHours: 2,
        medianGapHours: 7.5,
        p90GapHours: 9,
      },
      {
        checkpoint: "t24",
        pairs: 1,
        aligned: 0,
        windowHours: 6,
        medianGapHours: 30,
        p90GapHours: 30,
      },
      {
        checkpoint: "unknown",
        pairs: 1,
        aligned: 0,
        windowHours: null,
        medianGapHours: 0,
        p90GapHours: 0,
      },
    ]);
    assert.deepEqual(alignmentSummary([]), []);
  });
});
