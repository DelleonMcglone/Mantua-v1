/**
 * Tasks 116 and 119 — the matchup probability rows of an analysis: each
 * source apart and from the home side, what each number is, the model's
 * version and distance from the line, and no model while the consensus is
 * served.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisAdapter } from "./adapter-analysis.ts";
import { analysisResult } from "./fixtures.ts";
import type { MatchupProbability, Visualization } from "./visualization-types.ts";

const ctx = { steps: [] };
const run = (over: Record<string, unknown> = {}): Visualization[] =>
  analysisAdapter(analysisResult(over), ctx);
const ofKind = <K extends Visualization["kind"]>(vs: Visualization[], kind: K) =>
  vs.find((v): v is Extract<Visualization, { kind: K }> => v.kind === kind);

void describe("matchupProbability (through analysisAdapter)", () => {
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
    // Task 122 — the model's internal name is never in a label.
    assert.equal(p.rows[2]?.label, "Mantua model");
    // Task 119 — what each number is, the model's version and its distance from the line.
    assert.deepEqual(
      p.rows.map((r) => [r.role, r.version, r.vsLinePoints]),
      [
        ["reference", null, null],
        ["executable", null, null],
        ["model", "1", 4],
      ],
    );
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
    const blended = ofKind(
      run({
        production: { source: "market consensus", model: null },
        probabilities: { marketHomeBps: 6400, calibratedHomeBps: 6500 },
      }),
      "matchup_probability",
    );
    assert.equal(
      blended?.rows.some((r) => r.sourceKind === "mantua_blend"),
      false,
    );
  });

  void it("draws the calibrated blend as display only, with its version, when the server sends one", () => {
    const p = ofKind(
      run({
        probabilities: {
          marketHomeBps: 6400,
          calibratedHomeBps: 6550,
          calibrationVersion: "shrink-0.4",
        },
        analysis: { probabilityBps: 6800, confidence: "medium" },
      }),
      "matchup_probability",
    );
    const blend = p?.rows.find((r) => r.sourceKind === "mantua_blend");
    assert.deepEqual(
      [blend?.homeBps, blend?.role, blend?.version, blend?.vsLinePoints, blend?.executable],
      [6550, "display only", "shrink-0.4", 1.5, false],
    );
    // No blend sent: no row.
    assert.equal(
      run().some((v) => v.kind === "matchup_probability" && v.rows.length === 4),
      false,
    );
  });

  void it("gives a closed or stale pool price the role 'not tradable'", () => {
    const role = (market: unknown) =>
      ofKind(run({ market }), "matchup_probability")?.rows.find(
        (r) => r.sourceKind === "mantua_market",
      )?.role;
    assert.equal(role({ impliedProbabilityBps: 6200, state: "FROZEN" }), "not tradable");
    assert.equal(
      role({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 1200 }),
      "not tradable",
    );
    assert.equal(
      role({ impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 30 }),
      "executable",
    );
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
