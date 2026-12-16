import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import type { LiveGroup } from "../calibration/live.ts";
import { prospectiveLines, TARGETS } from "./prospective.ts";

const sig = (z: number) => 1 / (1 + Math.exp(-z));
function group(n: number, version: string): LiveGroup {
  const rnd = seededRandom(4);
  return {
    model: "elo",
    modelVersion: version,
    decision: "inactives",
    excluded: { pending: 3, tie: 0, rescheduled: 1, afterKickoff: 0 },
    rows: Array.from({ length: n }, (_, i) => {
      const m = (rnd() - 0.5) * 2;
      return {
        gameId: `g${String(i)}`,
        season: 2026,
        kickoffMs: i,
        p: sig(m + 0.3 * (rnd() - 0.5)),
        y: rnd() < sig(m) ? 1 : 0,
        pMarket: sig(m),
        pBase: 0.55,
        segments: {},
      };
    }),
  };
}
const decisionMarket = (g: LiveGroup) =>
  new Map(
    g.rows
      .map((r, i) => [r.gameId, i % 5 === 0 ? undefined : (r.pMarket ?? 0.5)] as const)
      .filter((e): e is [string, number] => e[1] !== undefined),
  );

void describe("prospective interim lines (Task 007)", () => {
  const g = group(120, "1.0.0+abc");
  const dm = decisionMarket(g);
  const lines = prospectiveLines(
    [g, group(40, "1.0.0+new")],
    (gr) => (gr === g ? dm : new Map()),
    () => new Map(),
    new Set(["elo@1.0.0+abc"]),
    { seed: 1, resamples: 200 },
  );
  void it("frozen versions are marked; a new version is reported apart, never pooled", () => {
    assert.equal(lines.length, 2);
    assert.equal(lines[0].frozen, true);
    assert.equal(lines[1].frozen, false);
  });
  void it("every test is interim below its pre-registered target, with the count shown", () => {
    assert.equal(lines[0].status.outcome, `interim (96 of ${String(TARGETS.outcome)})`); // only games with a decision-time market count
    assert.equal(lines[0].status.clv, `interim (0 of ${String(TARGETS.clv)})`);
    assert.deepEqual(TARGETS, { outcome: 1470, marketMoreReliable: 849, clv: 300 });
  });
  void it("market tests use only games with a decision-time market, and say how many", () => {
    assert.equal(lines[0].withDecisionMarket, 96);
    assert.equal(lines[0].pairedVsDecision?.n, 96);
    assert.equal(lines[0].pairedVsClose?.n, 120);
    assert.equal(lines[1].pairedVsDecision, null);
  });
});
