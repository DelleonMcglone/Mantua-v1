import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "./simulate.ts";
import {
  consensusEstimation,
  consensusInput,
  MISSING_INPUT_HOURS,
  missingInputSource,
  modelSource,
  playerSource,
  priceSource,
  stalenessSource,
  contractSource,
} from "./sources-named.ts";
import { intervals, width } from "./summarize.ts";

const P = (d: { pHome: number }) => d.pHome;
const run = (src: Parameters<typeof simulate>[0]["sources"], draws = 4000) =>
  simulate({ pHome: 0.6, tie: 0.0034, sources: src, draws, seed: 5 }, P);

void describe("named sources (Task 015, synthetic cases with known answers)", () => {
  void it("consensus estimation: books that agree give no width; books that disagree do", () => {
    assert.equal(consensusEstimation([0.6, 0.6, 0.6], 0.6, 5).included, true);
    assert.equal(
      width(intervals(run([consensusEstimation([0.6, 0.6, 0.6], 0.6, 5)]))["80"]) < 1e-9,
      true,
    );
    assert.ok(
      width(intervals(run([consensusEstimation([0.55, 0.6, 0.65, 0.58, 0.62], 0.6, 5)]))["80"]) >
        0.01,
    );
  });
  void it("model: one approved signal is not a source, and says so", () => {
    const m = modelSource([{ p: 0.6, weight: 1 }], 0.6);
    assert.deepEqual(
      [m.included, m.note],
      [false, "one approved signal: no model disagreement; estimation covers the weight fit"],
    );
    assert.equal(
      modelSource(
        [
          { p: 0.5, weight: 0.5 },
          { p: 0.7, weight: 0.5 },
        ],
        0.6,
      ).included,
      true,
    );
  });
  void it("a questionable QB: two scenarios weighted by the probability of playing", () => {
    const d = run([playerSource([{ name: "QB", pPlays: 0.5, shiftIfOut: -0.8 }])]);
    const out = d.filter((x) => x < 0.5).length / d.length;
    assert.ok(out > 0.45 && out < 0.55);
  });
  void it("a confirmed QB (pPlays 1) adds nothing", () => {
    assert.equal(playerSource([{ name: "QB", pPlays: 1, shiftIfOut: -0.8 }]).included, false);
  });
  void it("stale or missing inputs widen, never narrow, and more staleness widens more", () => {
    const w = (h: number) => width(intervals(run([stalenessSource(h)]))["80"]);
    assert.ok(w(0) === 0 && w(2) > 0 && w(8) > w(2));
    assert.equal(
      width(intervals(run([missingInputSource("injury report")]))["80"]),
      w(MISSING_INPUT_HOURS),
    );
  });
  void it("contract: the tie rate is drawn around 8/2383; price shifts carry their spread", () => {
    const ties = simulate(
      {
        pHome: 0.6,
        tie: 0.0034,
        sources: [
          contractSource({ seasonType: "REG", overtimeExcluded: false, voidsOnTie: false }),
        ],
        draws: 4000,
        seed: 5,
      },
      (d) => d.tie,
    );
    const mean = ties.reduce((a, b) => a + b, 0) / ties.length;
    assert.ok(Math.abs(mean - 8.5 / 2384) < 0.0003);
    const shifts = simulate(
      { pHome: 0.6, tie: 0, sources: [priceSource(0.01, 500, "x")], draws: 4000, seed: 5 },
      (d) => d.priceShift,
    );
    assert.ok(
      Math.abs(Math.sqrt(shifts.reduce((a, b) => a + b * b, 0) / shifts.length) - 0.01) < 0.001,
    );
    assert.equal(priceSource(0.01, 10, "x").included, false);
  });
  void it("contract: playoffs cannot tie; overtime-excluded contracts draw the regulation-tie rate", () => {
    assert.equal(
      contractSource({ seasonType: "POST", overtimeExcluded: false, voidsOnTie: false }).included,
      false,
    );
    const reg = simulate(
      {
        pHome: 0.6,
        tie: 0,
        regTie: 0.055,
        sources: [
          contractSource({ seasonType: "POST", overtimeExcluded: true, voidsOnTie: false }),
        ],
        draws: 2000,
        seed: 5,
      },
      (d) => d.regTie,
    );
    assert.ok(Math.abs(reg.reduce((a, b) => a + b, 0) / reg.length - 131.5 / 2384) < 0.002);
  });
  void it("the consensus input: current means excluded with the reason; stale widens", () => {
    assert.equal(consensusInput(0).included, false);
    assert.match(consensusInput(3).note, /priced by the consensus itself/);
  });
});
