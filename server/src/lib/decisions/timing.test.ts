/**
 * Task 033 — the flow's one piece of arithmetic: the 95th percentile of
 * step durations (nearest rank), and a look-back window's start.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { p95, timed, windowStart } from "./timing.ts";

void describe("flow timing (Task 033)", () => {
  it("takes the 95th percentile by nearest rank", () => {
    assert.equal(p95([]), null);
    assert.equal(p95([7]), 7);
    assert.equal(p95(Array.from({ length: 20 }, (_, i) => i + 1)), 19);
    assert.equal(p95(Array.from({ length: 100 }, (_, i) => 100 - i)), 95);
  });

  it("times work and opens windows", async () => {
    const r = await timed(() => Promise.resolve(42));
    assert.equal(r.value, 42);
    assert.ok(r.ms >= 0);
    assert.equal(windowStart(10_000_000, 1), 6_400_000);
  });
});
