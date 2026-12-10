/**
 * Task 116 — the registry: pairing, de-duplication, caps, and nothing from
 * a failed, running, unknown or throwing step.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisResult, teamStats } from "./fixtures.ts";
import {
  isVisualTool,
  MAX_PER_STEP,
  MAX_PER_TURN,
  visualizationsForSteps,
} from "./visualization-registry.ts";
import type { StepLike } from "./visualization-types.ts";

const step = (id: string, tool: string, data: unknown, status: StepLike["status"] = "ok") => ({
  id,
  tool,
  status,
  data,
});
const kinds = (m: ReadonlyMap<string, { kind: string }[]>, id: string) =>
  (m.get(id) ?? []).map((v) => v.kind);

void describe("visualizationsForSteps", () => {
  void it("draws an analysis beside its own step, in a fixed order", () => {
    const m = visualizationsForSteps([step("s1", "mantua_analyze_market", analysisResult())]);
    assert.deepEqual(kinds(m, "s1"), [
      "matchup_probability",
      "team_comparison",
      "probability_history",
    ]);
  });

  void it("pairs two team-stat reads into one comparison, on the second read", () => {
    const m = visualizationsForSteps([
      step("a", "get_team_stats", teamStats("Philadelphia Eagles", { wins: 10, losses: 3 })),
      step("x", "get_nfl_schedule", { games: [] }),
      step("b", "get_team_stats", teamStats("Dallas Cowboys", { wins: 6, losses: 7 })),
    ]);
    assert.equal(m.has("a"), false);
    assert.deepEqual(kinds(m, "b"), ["team_comparison"]);
    assert.equal(m.get("b")?.[0]?.id, "team_comparison:record:Dallas Cowboys|Philadelphia Eagles");
  });

  void it("draws nothing for one team, two seasons, or the same team twice", () => {
    const phi = teamStats("Philadelphia Eagles", { wins: 10, losses: 3 });
    assert.equal(visualizationsForSteps([step("a", "get_team_stats", phi)]).size, 0);
    const old = teamStats("Dallas Cowboys", { wins: 6, losses: 7, season: "2025" });
    assert.equal(
      visualizationsForSteps([step("a", "get_team_stats", phi), step("b", "get_team_stats", old)])
        .size,
      0,
    );
    assert.equal(
      visualizationsForSteps([step("a", "get_team_stats", phi), step("b", "get_team_stats", phi)])
        .size,
      0,
    );
  });

  void it("pairs nothing when three or more teams were read: order is not a matchup", () => {
    const m = visualizationsForSteps([
      step("a", "get_team_stats", teamStats("Philadelphia Eagles", { wins: 10, losses: 3 })),
      step("c", "get_team_stats", teamStats("Kansas City Chiefs", { wins: 11, losses: 2 })),
      step("b", "get_team_stats", teamStats("Dallas Cowboys", { wins: 6, losses: 7 })),
      step("d", "get_team_stats", teamStats("Denver Broncos", { wins: 8, losses: 5 })),
    ]);
    assert.equal(m.size, 0);
  });

  void it("pairs nothing when one of the team reads names no record", () => {
    const m = visualizationsForSteps([
      step("a", "get_team_stats", teamStats("Philadelphia Eagles", { wins: 10, losses: 3 })),
      step("x", "get_team_stats", { status: "ok", team: { name: "Kansas City Chiefs" } }),
      step("b", "get_team_stats", teamStats("Dallas Cowboys", { wins: 6, losses: 7 })),
    ]);
    assert.equal(m.size, 0);
  });

  void it("lets an adapter see only the reads that arrived before it", () => {
    const history = {
      status: "ok",
      marketId: "0xabc",
      points: [{ capturedAt: "2026-12-10T01:00:00.000Z", impliedProbability: 0.6 }],
    };
    const named = visualizationsForSteps([
      step("s1", "mantua_analyze_market", analysisResult()),
      step("h", "get_market_history", history),
    ]);
    assert.match(named.get("h")?.[0]?.title ?? "", /^Philadelphia Eagles to win/);
    // Read first, the history is not renamed when the analysis lands after it.
    const unnamed = visualizationsForSteps([
      step("h", "get_market_history", history),
      step("s1", "mantua_analyze_market", analysisResult()),
    ]);
    assert.equal(unnamed.get("h")?.[0]?.title, "Mantua market price");
  });

  void it("draws a dataset read twice once, where it was first read", () => {
    const m = visualizationsForSteps([
      step("s1", "mantua_analyze_market", analysisResult()),
      step("s2", "mantua_analyze_market", analysisResult()),
      // The same two teams' records again, from the stats reads.
      step("a", "get_team_stats", teamStats("Philadelphia Eagles", { wins: 10, losses: 3 })),
      step("b", "get_team_stats", teamStats("Dallas Cowboys", { wins: 6, losses: 6, ties: 1 })),
    ]);
    assert.equal(m.get("s1")?.length, 3);
    assert.equal(m.has("s2"), false);
    assert.equal(m.has("b"), false);
  });

  void it("ignores running, failed, unknown and malformed steps", () => {
    const m = visualizationsForSteps([
      step("r", "mantua_analyze_market", undefined, "running"),
      step("e", "mantua_analyze_market", analysisResult(), "error"),
      step("u", "mantua_execute_trade", analysisResult()),
      step("m", "mantua_slate_intelligence", { status: "ok", overview: 7 }),
      step("t", "get_team_stats", { record: "7-3" }),
    ]);
    assert.equal(m.size, 0);
  });

  void it("caps a step and a turn", () => {
    const many = Array.from({ length: 5 }, (_, n) =>
      step(
        `s${String(n)}`,
        "mantua_analyze_market",
        analysisResult({ game: { providerEventId: `g${String(n)}` }, team: `Home ${String(n)}` }),
      ),
    );
    const m = visualizationsForSteps(many);
    const total = [...m.values()].reduce((s, v) => s + v.length, 0);
    assert.ok(total <= MAX_PER_TURN);
    assert.ok([...m.values()].every((v) => v.length <= MAX_PER_STEP));
  });

  void it("knows which tools can draw", () => {
    assert.equal(isVisualTool("get_team_stats"), true);
    assert.equal(isVisualTool("mantua_compare_platforms"), true);
    assert.equal(isVisualTool("mantua_execute_trade"), false);
  });
});
