/**
 * Task 009 — information timing from snapshot data: the market's net move
 * between the model's forecast time and as_of, with the largest moves both
 * ways inside the window.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { marketMove } from "./timing.ts";

describe("marketMove", () => {
  const p = (asOfMs: number, homeProb: number) => ({
    asOfMs,
    kickoffMs: 100,
    homeProb,
    bookCount: 4,
  });
  it("measures the net move between two times and the largest moves both ways", () => {
    const m = marketMove([p(0, 0.5), p(10, 0.6), p(20, 0.45), p(30, 0.52), p(50, 0.9)], 5, 40);
    assert.ok(m);
    assert.ok(Math.abs(m.net - (Math.log(0.52 / 0.48) - 0)) < 1e-9);
    assert.ok(m.maxUp > 0.4 && m.maxDown < -0.2);
    assert.equal(m.points, 3);
  });

  it("is null without a snapshot at the start", () => {
    assert.equal(marketMove([p(10, 0.6)], 5, 40), null);
  });
});
