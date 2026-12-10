/**
 * Task 116 — `mantua_analyze_market` → visualizations: source honesty,
 * the same team on both sides, and nothing drawn from a result that is
 * live, consensus-only, malformed or missing.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisAdapter } from "./adapter-analysis.ts";
import { analysisResult } from "./fixtures.ts";
import type { ProbabilityHistory, Visualization } from "./visualization-types.ts";

const ctx = { steps: [] };
const run = (over: Record<string, unknown> = {}): Visualization[] =>
  analysisAdapter(analysisResult(over), ctx);
const ofKind = <K extends Visualization["kind"]>(vs: Visualization[], kind: K) =>
  vs.find((v): v is Extract<Visualization, { kind: K }> => v.kind === kind);

void describe("analysisAdapter", () => {
  void it("pairs the two records and draws the recorded line as two observed points", () => {
    const vs = run();
    assert.equal(ofKind(vs, "team_comparison")?.left, "Dallas Cowboys");
    const h = ofKind(vs, "probability_history") as ProbabilityHistory;
    assert.equal(h.outcome, "Philadelphia Eagles");
    assert.deepEqual(h.series[0]?.points, [
      { t: "2026-12-07T15:00:00.000Z", price: 0.61 },
      { t: "2026-12-10T01:00:00.000Z", price: 0.64 },
    ]);
    assert.equal(h.series[0]?.observations, 5);
    assert.match(h.notes[0] ?? "", /first and the latest of 5/);
    assert.equal(h.series[0]?.mantuaPool, false);
  });

  void it("draws one recorded line as one point, never a line", () => {
    const snapshot = analysisResult()["snapshot"] as Record<string, unknown>;
    const one = { ...(snapshot["line"] as object), observations: 1 };
    const h = ofKind(run({ snapshot: { ...snapshot, line: one } }), "probability_history");
    assert.equal(h?.series[0]?.points.length, 1);
  });

  void it("draws nothing for a live game, a failed result or garbage", () => {
    assert.deepEqual(run({ brief: { status: "live" } }), []);
    assert.deepEqual(run({ status: "not_found" }), []);
    assert.deepEqual(analysisAdapter(null, ctx), []);
    assert.deepEqual(analysisAdapter("ok", ctx), []);
    assert.deepEqual(analysisAdapter({ status: "ok" }, ctx), []);
  });
});
