/**
 * Tasks 116 and 118 — the registry's caps, and which tools can draw.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisResult } from "./fixtures.ts";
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
void describe("visualizationsForSteps: caps", () => {
  void it("caps a step and a turn", () => {
    const many = Array.from({ length: 5 }, (_, n) =>
      step(
        `s${String(n)}`,
        "mantua_analyze_market",
        analysisResult({ game: { providerEventId: `g${String(n)}` }, team: `Home ${String(n)}` }),
      ),
    );
    const m = visualizationsForSteps(many);
    const all = [...m.values()].flat();
    // The collapsed calculator does not take a chart's place in the turn.
    assert.ok(all.filter((v) => v.kind !== "ev_simulator").length <= MAX_PER_TURN);
    assert.ok([...m.values()].every((v) => v.length <= MAX_PER_STEP));
    // Charts read after the cap still draw nothing: the later analyses lost theirs.
    assert.equal(m.has("s4"), true);
    assert.deepEqual(
      (m.get("s4") ?? []).map((v) => v.kind),
      ["ev_simulator"],
    );
  });

  void it("knows which tools can draw", () => {
    assert.equal(isVisualTool("get_team_stats"), true);
    assert.equal(isVisualTool("mantua_compare_platforms"), true);
    assert.equal(isVisualTool("mantua_execute_trade"), false);
  });
});
