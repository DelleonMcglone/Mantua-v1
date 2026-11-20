/**
 * Task 008 — nested walk-forward and the pre-registered method choice:
 * no fold ever fits on its own test season; the simplest method within
 * the interval of the best one is chosen; the evidence-flag record.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flagRecord } from "./flag-record.ts";
import { syntheticRows } from "./fixtures.ts";
import { nestedWalkForward } from "./nested.ts";
import { chooseMethod } from "./select.ts";

describe("nestedWalkForward", () => {
  const rows = syntheticRows({
    seed: 7,
    seasons: [2016, 2017, 2018, 2019],
    perSeason: 300,
    useful: ["u"],
    noise: ["n"],
  });

  it("predicts each test season with weights fitted on earlier seasons only", () => {
    const folds = nestedWalkForward(
      rows,
      ["u", "n"],
      [2018, 2019],
      ["market only", "shrunk stacking"],
    );
    assert.equal(folds.length, 4);
    for (const f of folds) {
      assert.ok(
        f.trainSeasons.every((s) => s < f.test),
        JSON.stringify(f.trainSeasons),
      );
      assert.equal(f.predictions.size, 300);
    }
    const mkt = folds.find((f) => f.method === "market only" && f.test === 2018);
    const r = rows.find((x) => x.season === 2018);
    assert.equal(mkt?.predictions.get(r?.gameId ?? ""), r?.market);
  });

  it("the useful model earns weight out of sample", () => {
    const folds = nestedWalkForward(rows, ["u", "n"], [2019], ["shrunk stacking"]);
    assert.ok(folds[0].weights.w.u > 0.1, JSON.stringify(folds[0].weights));
  });
});

describe("chooseMethod", () => {
  const opts = { seed: 1, resamples: 500 };

  it("prefers the simpler method when the difference is inside the interval", () => {
    const n = 400;
    const wiggle = (i: number) => (i % 2 ? 0.05 : -0.05);
    const losses = {
      "market only": Array.from({ length: n }, (_, i) => 0.6 + wiggle(i)),
      "shrunk stacking": Array.from({ length: n }, (_, i) => 0.599 + wiggle(i + 1)),
    };
    assert.equal(chooseMethod(losses, opts).chosen, "market only");
  });

  it("keeps the winner when it is clearly better", () => {
    const n = 400;
    const losses = {
      "market only": Array.from({ length: n }, () => 0.6),
      "shrunk stacking": Array.from({ length: n }, (_, i) => 0.55 + (i % 2 ? 0.001 : -0.001)),
    };
    assert.equal(chooseMethod(losses, opts).chosen, "shrunk stacking");
  });
});

describe("flagRecord", () => {
  it("scores only flagged games: hit rate and loss difference to the market", () => {
    const r = flagRecord(
      [
        { p: 0.7, market: 0.5, y: 1, flag: true },
        { p: 0.3, market: 0.5, y: 1, flag: true },
        { p: 0.9, market: 0.5, y: 0, flag: false },
      ],
      { seed: 1, resamples: 200 },
    );
    assert.equal(r.flagged, 2);
    assert.equal(r.hitRate?.mean, 0.5);
    assert.ok(r.lossDiff !== null);
  });

  it("with nothing flagged says so instead of inventing a record", () => {
    const r = flagRecord([{ p: 0.5, market: 0.5, y: 1, flag: false }], { seed: 1, resamples: 200 });
    assert.equal(r.flagged, 0);
    assert.equal(r.hitRate, null);
    assert.equal(r.lossDiff, null);
  });
});
