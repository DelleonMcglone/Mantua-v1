import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { helps, pairedDelta, pool, scoreLine, type Pooled } from "./adj-eval.ts";
import type { FeatureRow } from "./features.ts";

const seg = { qbChange: false, heavyInjury: false, shortRest: false, neutral: false, stage: "x" };
const row = (id: string, y: 0 | 1 | null): FeatureRow => ({
  gameId: id,
  season: 2024,
  homeTeam: "A",
  kickoffMs: 0,
  y,
  x: {},
  seg,
});

void describe("adj-eval (Task 004)", () => {
  void it("pool drops ties / open games and games without a prediction", () => {
    const rows = [row("a", 1), row("b", null), row("c", 0)];
    assert.deepEqual(
      pool(
        new Map([
          ["a", 0.6],
          ["b", 0.5],
        ]),
        rows,
      ).map((r) => r.gameId),
      ["a"],
    );
  });
  void it("pairedDelta is a − b per game, hand-computed, on the shared games only", () => {
    const a: Pooled[] = [
      { gameId: "1", season: 2024, p: 0.8, y: 1, seg },
      { gameId: "2", season: 2024, p: 0.4, y: 0, seg },
    ];
    const b: Pooled[] = [{ gameId: "1", season: 2024, p: 0.6, y: 1, seg }];
    const d = pairedDelta(a, b, 7);
    assert.equal(d.n, 1);
    assert.ok(Math.abs((d.brier?.mean ?? 0) - (0.04 - 0.16)) < 1e-12);
    assert.ok(Math.abs((d.logLoss?.mean ?? 0) - (-Math.log(0.8) + Math.log(0.6))) < 1e-12);
  });
  void it("a component helps only when removing it worsens Brier with the interval above 0", () => {
    assert.equal(helps({ n: 10, brier: { mean: 0.01, lo: 0.002, hi: 0.02 }, logLoss: null }), true);
    assert.equal(
      helps({ n: 10, brier: { mean: 0.01, lo: -0.002, hi: 0.02 }, logLoss: null }),
      false,
    );
  });
  void it("scoreLine carries n, Brier and log loss", () => {
    const s = scoreLine([{ gameId: "1", season: 2024, p: 0.8, y: 1, seg }], 7);
    assert.equal(s.n, 1);
    assert.ok(Math.abs((s.brier ?? 0) - 0.04) < 1e-12);
  });
});
