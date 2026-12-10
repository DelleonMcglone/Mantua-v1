/**
 * Task 119 — the model comparison: a baseline and a served model, each
 * for the analysed team, and never a number the result does not state.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { modelComparisonAdapter } from "./adapter-models.ts";
import { analysisResult } from "./fixtures.ts";
import type { ModelComparison } from "./visualization-types-models.ts";

const ctx = { steps: [] };
const run = (over: Record<string, unknown> = {}) =>
  modelComparisonAdapter(analysisResult(over), ctx) as ModelComparison[];

void describe("modelComparisonAdapter", () => {
  void it("sets the served model against the sportsbook baseline, in points", () => {
    const [v] = run({
      production: { source: "model", model: "v_adjustments", version: "task-004", role: "score" },
    });
    assert.equal(v.id, "model_comparison:401:Philadelphia Eagles");
    assert.equal(v.outcome, "Philadelphia Eagles");
    assert.deepEqual(
      v.rows.map((r) => [r.role, r.bps, r.gapPoints, r.version]),
      [
        ["baseline", 6400, null, null],
        ["score", 6800, 4, "task-004"],
      ],
    );
    assert.match(v.rows[1]?.label ?? "", /v_adjustments/);
    assert.equal(v.asOf, "2026-12-10T02:00:00.000Z");
  });

  void it("names the role the result states, and says model when it states none", () => {
    const role = (production: Record<string, unknown>) => run({ production })[0]?.rows[1]?.role;
    assert.equal(
      role({ source: "model", model: "m", version: "1", role: "production" }),
      "production",
    );
    assert.equal(role({ source: "model", model: "m", version: "1" }), "model");
    assert.equal(role({ source: "model", model: "m", version: "1", role: "champion" }), "model");
  });

  void it("turns every row to the analysed team on an away-side analysis", () => {
    const [v] = run({
      side: "away",
      team: "Dallas Cowboys",
      opponent: "Philadelphia Eagles",
      analysis: { probabilityBps: 3300 },
    });
    assert.equal(v.outcome, "Dallas Cowboys");
    // The line has the home team at 64%, so the away team at 36%.
    assert.deepEqual(
      v.rows.map((r) => [r.bps, r.gapPoints]),
      [
        [3600, null],
        [3300, -3],
      ],
    );
  });

  void it("draws nothing when the market consensus is served: there is no model", () => {
    assert.deepEqual(run({ production: { source: "market consensus", model: null } }), []);
  });

  void it("draws nothing without a baseline, a model number or a pregame game", () => {
    assert.deepEqual(run({ probabilities: {} }), []);
    assert.deepEqual(run({ analysis: {} }), []);
    assert.deepEqual(run({ analysis: { probabilityBps: 12_000 } }), []);
    assert.deepEqual(run({ brief: { status: "live" } }), []);
    assert.deepEqual(run({ status: "unavailable" }), []);
    assert.deepEqual(modelComparisonAdapter(null, ctx), []);
  });

  void it("adds the blend only when the result carries it, as display only", () => {
    const [v] = run({
      probabilities: {
        marketHomeBps: 6400,
        calibratedHomeBps: 6610,
        calibrationVersion: "shrink-0.5",
      },
    });
    const blend = v.rows.find((r) => r.role === "blend");
    assert.deepEqual([blend?.bps, blend?.gapPoints, blend?.version], [6610, 2.1, "shrink-0.5"]);
    assert.match(blend?.label ?? "", /display only/);
    assert.equal(
      run()[0]?.rows.some((r) => r.role === "blend"),
      false,
    );
  });

  void it("names a shadow model only to say it is not shown, and never its number", () => {
    const [v] = run({
      probabilities: {
        marketHomeBps: 6400,
        teamStrengthState: "shadow",
        teamStrengthCandidateHomeBps: 7100,
      },
    });
    assert.equal(v.withheld.length, 1);
    assert.match(v.withheld[0] ?? "", /shadow.*not shown/);
    assert.equal(/7100|71\.0/.test(JSON.stringify(v)), false);
    assert.deepEqual(run()[0]?.withheld, []);
  });

  void it("says that no uncertainty range and no ensemble is served", () => {
    const [v] = run();
    assert.ok(v.notes.some((n) => /no uncertainty range/i.test(n)));
    assert.ok(v.notes.some((n) => /no ensemble/i.test(n)));
  });
});
