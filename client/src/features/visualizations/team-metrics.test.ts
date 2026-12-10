/**
 * Task 116 — paired record metrics: only what both sides state, one season.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { recordComparison, teamLine } from "./team-metrics.ts";

const src = { source: "official standings feed" };
const phi = teamLine(
  "Philadelphia Eagles",
  { season: "2026", wins: 10, losses: 3, ties: 0, pointsFor: 356, pointsAgainst: 250 },
  src,
);
const dal = teamLine(
  "Dallas Cowboys",
  { season: "2026", wins: 6, losses: 6, ties: 1, pointsFor: 287, pointsAgainst: 320 },
  src,
);

void describe("teamLine", () => {
  void it("refuses a record that is not one", () => {
    assert.equal(teamLine("X", "7-3", src), null);
    assert.equal(teamLine("X", { season: "2026", wins: 0, losses: 0 }, src), null);
    assert.equal(teamLine("X", { season: "2026", wins: "7", losses: 3 }, src), null);
    assert.equal(teamLine(null, { season: "2026", wins: 7, losses: 3 }, src), null);
  });
});

void describe("recordComparison", () => {
  void it("pairs win rate and points per game, marking points allowed as lower-is-better", () => {
    assert.ok(phi && dal);
    const c = recordComparison(phi, dal);
    assert.ok(c);
    assert.deepEqual(
      c.metrics.map((m) => [m.key, m.left, m.right, m.lowerIsBetter]),
      [
        ["winRate", 77, 50, false],
        ["pointsFor", 27.4, 22.1, false],
        ["pointsAgainst", 19.2, 24.6, true],
      ],
    );
    assert.equal(c.metrics[0]?.rightNote, "6-6-1, 13 games");
    assert.equal(c.id, "team_comparison:record:Dallas Cowboys|Philadelphia Eagles");
  });

  void it("drops a metric one side does not state, and zero is a value", () => {
    assert.ok(phi);
    const noPoints = teamLine("Dallas Cowboys", { season: "2026", wins: 6, losses: 7 }, src);
    assert.ok(noPoints);
    assert.deepEqual(
      recordComparison(phi, noPoints)?.metrics.map((m) => m.key),
      ["winRate"],
    );
    const winless = teamLine("Dallas Cowboys", { season: "2026", wins: 0, losses: 13 }, src);
    assert.ok(winless);
    assert.equal(recordComparison(phi, winless)?.metrics[0]?.right, 0);
  });

  void it("never pairs two seasons, or a team with itself", () => {
    assert.ok(phi && dal);
    assert.equal(recordComparison(phi, { ...dal, season: "2025" }), null);
    assert.equal(recordComparison(phi, phi), null);
  });
});
