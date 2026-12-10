/**
 * Task 116 — `mantua_analyze_market` → visualizations: source honesty,
 * the same team on both sides, and nothing drawn from a result that is
 * live, consensus-only, malformed or missing.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisAdapter } from "./adapter-analysis.ts";
import { analysisResult } from "./fixtures.ts";
import type {
  MatchupProbability,
  ProbabilityHistory,
  Visualization,
} from "./visualization-types.ts";

const ctx = { steps: [] };
const run = (over: Record<string, unknown> = {}): Visualization[] =>
  analysisAdapter(analysisResult(over), ctx);
const ofKind = <K extends Visualization["kind"]>(vs: Visualization[], kind: K) =>
  vs.find((v): v is Extract<Visualization, { kind: K }> => v.kind === kind);

void describe("analysisAdapter", () => {
  void it("draws the line, the pool and the model apart, each from the home side", () => {
    const p = ofKind(run(), "matchup_probability") as MatchupProbability;
    assert.equal(p.home, "Philadelphia Eagles");
    assert.deepEqual(
      p.rows.map((r) => [r.sourceKind, r.homeBps, r.awayBps, r.executable]),
      [
        ["sportsbook", 6400, 3600, false],
        ["mantua_market", 6200, 3800, true],
        ["mantua_model", 6800, 3200, false],
      ],
    );
    assert.match(p.rows[2]?.label ?? "", /v_adjustments/);
    assert.equal(p.asOf, "2026-12-10T02:00:00.000Z");
  });

  void it("flips an away-side analysis to the home side, market reference untouched", () => {
    const p = ofKind(
      run({
        side: "away",
        team: "Dallas Cowboys",
        opponent: "Philadelphia Eagles",
        analysis: { probabilityBps: 3200 },
        market: { impliedProbabilityBps: 3800, state: "OPEN", priceAgeSeconds: 30 },
      }),
      "matchup_probability",
    );
    assert.equal(p?.home, "Philadelphia Eagles");
    assert.deepEqual(
      p.rows.map((r) => r.homeBps),
      [6400, 6200, 6800],
    );
  });

  void it("never draws a model while the slot serves the market consensus", () => {
    const p = ofKind(
      run({ production: { source: "market consensus", model: null } }),
      "matchup_probability",
    );
    assert.deepEqual(
      p?.rows.map((r) => r.sourceKind),
      ["sportsbook", "mantua_market"],
    );
    assert.match(p.notes[0], /no separate model number/);
  });

  void it("calls a pool price executable only while the pool is open", () => {
    const closed = ofKind(
      run({ market: { impliedProbabilityBps: 6200, state: "FROZEN" } }),
      "matchup_probability",
    );
    const pool = closed?.rows.find((r) => r.sourceKind === "mantua_market");
    assert.equal(pool?.executable, false);
    assert.match(pool.label, /pool not open/);
    const unstated = ofKind(
      run({ market: { impliedProbabilityBps: 6200 } }),
      "matchup_probability",
    );
    assert.equal(unstated?.rows.find((r) => r.sourceKind === "mantua_market")?.executable, false);
    // Open, but captured twenty minutes ago: shown, not called executable.
    const stale = ofKind(
      run({ market: { impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 1200 } }),
      "matchup_probability",
    )?.rows.find((r) => r.sourceKind === "mantua_market");
    assert.equal(stale?.executable, false);
    assert.match(stale.label, /captured 20 min ago/);
  });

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

  void it("drops only the rows whose values are missing or out of range", () => {
    const p = ofKind(
      run({ probabilities: { marketHomeBps: 64 }, market: null, snapshot: {} }),
      "matchup_probability",
    );
    // 64 is inside 0–10 000 bps, so it is 0.64%, drawn as stated; null pool is left out.
    assert.deepEqual(
      p?.rows.map((r) => r.sourceKind),
      ["sportsbook", "mantua_model"],
    );
    const none = run({
      probabilities: { marketHomeBps: 640_000 },
      market: null,
      production: { source: "market consensus" },
      snapshot: {},
    });
    assert.deepEqual(none, []);
  });
});
