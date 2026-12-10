/**
 * Task 116 — formatting, the zoomed axis and the honest history ranges.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  asOfLabel,
  availableRanges,
  changePoints,
  dayLabel,
  inRange,
  pct,
  percent,
  position,
  pp,
  signedValue,
  zoomAxis,
} from "./viz-format.ts";
import type { HistorySeries } from "./visualization-types.ts";

const H = 3_600_000;
const T0 = Date.parse("2026-12-10T00:00:00.000Z");
const series = (hoursAgo: number[], prices?: number[]): HistorySeries => ({
  key: "mantua_market",
  label: "Mantua market price",
  mantuaPool: true,
  observations: hoursAgo.length,
  points: hoursAgo.map((h, i) => ({
    t: new Date(T0 - h * H).toISOString(),
    price: prices?.[i] ?? 0.5,
  })),
});

void describe("formatting", () => {
  void it("writes probabilities, gaps and signed values with their units", () => {
    assert.equal(pct(6400), "64.0%");
    assert.equal(pct(0), "0.0%");
    assert.equal(percent(0.645), "64.5%");
    assert.equal(pp(6.2), "+6.2 pp");
    assert.equal(pp(-2.4), "−2.4 pp");
    assert.equal(pp(0), "0.0 pp");
    assert.equal(signedValue(-3.5, 1), "−3.5");
    assert.equal(signedValue(27.4, 1), "27.4");
    assert.equal(asOfLabel(null), null);
    assert.equal(asOfLabel("soon"), null);
    assert.equal(typeof asOfLabel("2026-12-10T02:00:00Z"), "string");
    assert.equal(dayLabel(null), null);
    assert.equal(dayLabel("soon"), null);
    assert.match(dayLabel("2026-12-10T12:00:00Z") ?? "", /2026/);
  });
});

void describe("zoomAxis", () => {
  void it("zooms to the quotes with labelled, padded ends inside 0–100%", () => {
    assert.deepEqual(zoomAxis([6400, 6550, 6300]), { lo: 5900, hi: 7000 });
    assert.deepEqual(zoomAxis([9900]), { lo: 9400, hi: 10_000 });
    assert.deepEqual(zoomAxis([100]), { lo: 0, hi: 600 });
    assert.equal(zoomAxis([]), null);
    assert.equal(position(6400, { lo: 5900, hi: 6900 }), 50);
  });
});

void describe("history ranges", () => {
  void it("offers a range only when the observations start before it", () => {
    assert.deepEqual(availableRanges([series([0, 2, 5])]), ["All"]);
    assert.deepEqual(availableRanges([series([0, 3, 30])]), ["6H", "24H", "All"]);
    assert.deepEqual(availableRanges([series([0, 24, 24 * 9])]), ["6H", "24H", "7D", "All"]);
    assert.deepEqual(availableRanges([series([])]), ["All"]);
    assert.deepEqual(availableRanges([series([4])]), ["All"]);
    // First and last of forty observations: nothing honest to zoom into.
    assert.deepEqual(availableRanges([{ ...series([0, 30]), observations: 40 }]), ["All"]);
  });

  void it("filters back from the latest observation and never adds a point", () => {
    const s = series([30, 5, 0]);
    assert.equal(inRange([s], "6H")[0]?.points.length, 2);
    assert.equal(inRange([s], "24H")[0]?.points.length, 2);
    assert.equal(inRange([s], "All")[0]?.points.length, 3);
  });

  void it("measures change only between two observations", () => {
    assert.equal(changePoints(series([10, 0], [0.61, 0.64])), 3);
    assert.equal(changePoints(series([0], [0.64])), null);
  });
});
