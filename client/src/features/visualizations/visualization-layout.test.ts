/**
 * Task 121 — which charts of a read share a row: neighbouring compact
 * charts pair, everything else is a full row, and the order never changes.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { analysisResult } from "./fixtures.ts";
import { COMPACT_KINDS, layoutRows } from "./visualization-layout.ts";
import { visualizationsForSteps } from "./visualization-registry.ts";
import type { Visualization, VisualizationKind } from "./visualization-types.ts";

const viz = (kind: VisualizationKind, n: number): Visualization =>
  ({ kind, id: `${kind}:${String(n)}` }) as Visualization;
const shape = (items: Visualization[]) => layoutRows(items).map((r) => r.items.map((v) => v.kind));
/** Every kind; the compiler keeps this complete when a kind is added. */
const KINDS: Record<VisualizationKind, true> = {
  matchup_probability: true,
  team_comparison: true,
  divergence: true,
  venue_comparison: true,
  probability_history: true,
  live_game: true,
  ev_simulator: true,
  portfolio_exposure: true,
  calibration: true,
};
const ALL = Object.keys(KINDS) as VisualizationKind[];

void describe("layoutRows", () => {
  void it("pairs the probability bars with the team comparison in a real analysis", () => {
    const charts = [
      ...visualizationsForSteps([
        { id: "s1", tool: "mantua_analyze_market", status: "ok", data: analysisResult() },
      ]).values(),
    ].flat();
    assert.deepEqual(shape(charts), [
      ["matchup_probability", "team_comparison"],
      ["probability_history"],
      ["ev_simulator"],
    ]);
  });

  void it("gives a wide chart a row of its own, wherever it sits", () => {
    assert.deepEqual(
      shape([
        viz("matchup_probability", 1),
        viz("probability_history", 1),
        viz("team_comparison", 1),
      ]),
      [["matchup_probability"], ["probability_history"], ["team_comparison"]],
    );
    for (const kind of ALL.filter((k) => !COMPACT_KINDS.has(k))) {
      assert.deepEqual(shape([viz(kind, 1), viz(kind, 2)]), [[kind], [kind]], kind);
      assert.deepEqual(
        shape([viz("team_comparison", 1), viz(kind, 1)]),
        [["team_comparison"], [kind]],
        kind,
      );
    }
  });

  void it("pairs two at a time and leaves an odd one full width", () => {
    const three = [1, 2, 3].map((n) => viz("matchup_probability", n));
    assert.deepEqual(shape(three), [
      ["matchup_probability", "matchup_probability"],
      ["matchup_probability"],
    ]);
    assert.deepEqual(shape([viz("team_comparison", 1)]), [["team_comparison"]]);
    assert.deepEqual(shape([]), []);
  });

  void it("keeps every chart once, in the order given, with a stable key per row", () => {
    const items = ALL.flatMap((k, n) => [viz(k, n), viz("matchup_probability", n + 100)]);
    const rows = layoutRows(items);
    assert.deepEqual(
      rows.flatMap((r) => r.items.map((v) => v.id)),
      items.map((v) => v.id),
    );
    assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
    for (const r of rows) {
      assert.equal(r.key, r.items[0]?.id);
      assert.ok(r.items.length === 1 || r.items.length === 2);
    }
  });
});
