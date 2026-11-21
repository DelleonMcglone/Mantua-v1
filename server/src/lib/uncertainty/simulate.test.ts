import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalLogitSource } from "./sources.ts";
import { simulate } from "./simulate.ts";
import { intervals, percentileInterval } from "./summarize.ts";

const f = (d: { pHome: number }) => d.pHome;

void describe("simulate (Task 015 joint simulation)", () => {
  void it("seeded: the same spec gives the same draws", () => {
    const spec = {
      pHome: 0.6,
      tie: 0.003,
      sources: [normalLogitSource("input", 0.2, "x")],
      draws: 500,
      seed: 7,
    };
    assert.deepEqual(simulate(spec, f), simulate(spec, f));
  });
  void it("no source on: every draw is the central value", () => {
    const d = simulate(
      {
        pHome: 0.6,
        tie: 0.003,
        sources: [normalLogitSource("input", 0.2, "x")],
        draws: 10,
        seed: 7,
        disabled: new Set(["input"]),
      },
      f,
    );
    assert.ok(d.every((x) => Math.abs(x - 0.6) < 1e-12));
  });
  void it("log-odds keeps draws inside (0, 1) even near the edges", () => {
    const d = simulate(
      {
        pHome: 0.995,
        tie: 0.003,
        sources: [normalLogitSource("input", 2, "x")],
        draws: 2000,
        seed: 3,
      },
      f,
    );
    assert.ok(d.every((x) => x > 0 && x < 1));
  });
  void it("switching one source off leaves another source's draws unchanged", () => {
    const a = normalLogitSource("input", 0.3, "a");
    const b = normalLogitSource("estimation", 0.3, "b");
    const onlyA = simulate(
      {
        pHome: 0.5,
        tie: 0,
        sources: [a, b],
        draws: 50,
        seed: 11,
        disabled: new Set(["estimation"]),
      },
      f,
    );
    const aAlone = simulate({ pHome: 0.5, tie: 0, sources: [a], draws: 50, seed: 11 }, f);
    assert.deepEqual(onlyA, aAlone);
  });
});

void describe("summarize (moved from Task 008)", () => {
  void it("linear-interpolation percentile interval, as 008 computed it", () => {
    assert.deepEqual(percentileInterval([1, 2, 3, 4, 5], 0.5), [2, 4]);
    assert.equal(percentileInterval([], 0.5), null);
  });
  void it("50 / 80 / 95% intervals from draws", () => {
    const xs = Array.from({ length: 101 }, (_, i) => i / 100);
    const r = intervals(xs);
    const round = (iv: [number, number]) => iv.map((x) => Math.round(x * 1e9) / 1e9);
    assert.deepEqual(
      [round(r["50"]), round(r["80"]), round(r["95"])],
      [
        [0.25, 0.75],
        [0.1, 0.9],
        [0.025, 0.975],
      ],
    );
  });
});
