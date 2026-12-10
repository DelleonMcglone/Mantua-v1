/**
 * Task 119 — the calibration chart: bands only from a matched, sufficient
 * sample, a verdict only in the result's own label, and nothing drawn
 * from a result that does not add up.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { calibrationAdapter } from "./adapter-calibration.ts";
import { calibrationBand, calibrationResult } from "./fixtures.ts";
import type { Calibration } from "./visualization-types-models.ts";

const ctx = { steps: [] };
const run = (over: Record<string, unknown> = {}) =>
  calibrationAdapter(calibrationResult(over), ctx) as Calibration[];

void describe("calibrationAdapter", () => {
  void it("reads the sample, the bands and both Brier scores", () => {
    const [v] = run();
    assert.equal(v.kind, "calibration");
    assert.deepEqual([v.games, v.minimumGames, v.sufficient, v.league], [60, 30, true, "nfl"]);
    assert.deepEqual(
      v.bands.map((b) => [b.fromBps, b.games, b.meanPredictedBps, b.observedBps, b.thin]),
      [
        [4000, 6, 4500, 3333, true],
        [5000, 24, 5500, 5417, false],
        [6000, 30, 6500, 7000, false],
      ],
    );
    assert.deepEqual(v.brier, { model: 0.2312, baseline: 0.2268, verdict: "noise" });
    assert.equal(v.calibrationErrorPoints, 4.2);
    assert.deepEqual(v.versions[0], { version: "a1b2c3", games: 44 });
    assert.deepEqual(v.leftOut, { noReference: 4, pending: 16 });
    assert.equal(v.asOf, "2026-12-10T05:00:00.000Z");
    assert.deepEqual(v.period, {
      from: "2026-09-10T00:20:00.000Z",
      to: "2026-12-08T01:15:00.000Z",
    });
  });

  void it("maps each label to its verdict and drops a label it does not know", () => {
    const verdict = (label: string) =>
      run({ brier: { games: 60, model: 0.2, baseline: 0.21, label } })[0]?.brier?.verdict;
    assert.equal(verdict("agent better"), "better");
    assert.equal(verdict("agent worse"), "worse");
    assert.equal(verdict("too few to judge"), "too_few");
    assert.equal(
      run({ brier: { games: 60, model: 0.2, baseline: 0.21, label: "wins" } })[0]?.brier,
      null,
    );
  });

  void it("keeps the counts and draws no band or verdict when the games are too few", () => {
    const [v] = run({ sufficient: false, games: 12, bins: [calibrationBand(6000, 12, 6667)] });
    assert.equal(v.sufficient, false);
    assert.equal(v.games, 12);
    assert.deepEqual(v.bands, []);
    assert.equal(v.brier, null);
    assert.equal(v.calibrationErrorPoints, null);
  });

  void it("an empty record is an insufficient one, with no period", () => {
    const [v] = run({ sufficient: false, games: 0, bins: [], period: null, versions: [] });
    assert.deepEqual([v.games, v.sufficient, v.period], [0, false, null]);
  });

  void it("does not compare Brier scores from different games", () => {
    assert.equal(
      run({ brier: { games: 48, model: 0.2, baseline: 0.21, label: "agent better" } })[0]?.brier,
      null,
    );
    assert.equal(
      run({ brier: { games: 60, model: 1.4, baseline: 0.21, label: "agent better" } })[0]?.brier,
      null,
    );
    assert.equal(
      run({ brier: { games: 60, model: 0.2, baseline: null, label: "agent better" } })[0]?.brier,
      null,
    );
  });

  void it("draws nothing from bands that do not add up to the games", () => {
    assert.deepEqual(run({ bins: [calibrationBand(6000, 30, 7000)] }), []);
    // A malformed band is dropped, so the rest no longer add up.
    const bad = {
      fromBps: 5000,
      toBps: 6000,
      games: 24,
      meanPredictedBps: 5500,
      observedBps: 12_000,
    };
    assert.deepEqual(
      run({ bins: [calibrationBand(4000, 6, 3333), bad, calibrationBand(6000, 30, 7000)] }),
      [],
    );
    const offGrid = { ...calibrationBand(5000, 24, 5417), fromBps: 5250 };
    assert.deepEqual(
      run({ bins: [calibrationBand(4000, 6, 3333), offGrid, calibrationBand(6000, 30, 7000)] }),
      [],
    );
    const twice = [calibrationBand(6000, 30, 7000), calibrationBand(6000, 30, 7000)];
    assert.deepEqual(run({ bins: twice }), []);
  });

  void it("drops a band whose mean lies outside it", () => {
    const outside = { ...calibrationBand(5000, 24, 5417), meanPredictedBps: 6100 };
    const bins = [calibrationBand(4000, 6, 3333), outside, calibrationBand(6000, 30, 7000)];
    assert.deepEqual(run({ bins }), []);
  });

  void it("says whose record it is", () => {
    assert.ok(run()[0]?.notes.some((n) => /own estimator.*score model.*not in this/.test(n)));
  });

  void it("draws nothing from a failed, unsure or malformed result", () => {
    assert.deepEqual(run({ status: "error" }), []);
    assert.deepEqual(run({ games: "60" }), []);
    assert.deepEqual(run({ minimumGames: 0 }), []);
    assert.deepEqual(run({ sufficient: "yes" }), []);
    // The server's own rule: sufficient is the games reaching the minimum.
    assert.deepEqual(
      run({ games: 12, sufficient: true, bins: [calibrationBand(6000, 12, 6667)] }),
      [],
    );
    assert.deepEqual(calibrationAdapter(undefined, ctx), []);
  });

  void it("a different read is a different card; the same read is the same one", () => {
    const id = (over: Record<string, unknown> = {}) => run(over)[0]?.id;
    assert.equal(id(), id());
    assert.notEqual(id(), id({ scope: { league: null } }));
    assert.notEqual(id(), id({ games: 61 }));
  });

  void it("orders the bands and keeps only well-formed versions", () => {
    const [v] = run({
      bins: [
        calibrationBand(6000, 30, 7000),
        calibrationBand(4000, 6, 3333),
        calibrationBand(5000, 24, 5417),
      ],
      versions: [{ version: "a1b2c3", games: 44 }, { version: 7, games: 1 }, { games: 3 }],
    });
    assert.deepEqual(
      v.bands.map((b) => b.fromBps),
      [4000, 5000, 6000],
    );
    assert.deepEqual(v.versions, [{ version: "a1b2c3", games: 44 }]);
  });
});
