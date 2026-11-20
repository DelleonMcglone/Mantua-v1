/**
 * Task 009 — the side-by-side comparison and the weekly slate: market,
 * every model and the synthesis with gaps in points and log-odds, weights
 * and verdicts; sides, spread and eligible agreement; forecasts newer than
 * as_of refused; models without a forecast listed; slate ordering.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareFrom } from "./compare.ts";
import { slate } from "./slate.ts";

const T = 1_000;
const model = (name: string, p: number | null, over = {}) => ({
  model: name,
  p,
  asOf: p === null ? null : T - 10,
  verdict: "market is more reliable",
  weight: 0,
  eligible: false,
  ...over,
});
const input = (models = [model("a", 0.6), model("b", 0.4), model("c", 0.51)], synthP = 0.5) => ({
  gameId: "g",
  asOf: T,
  decision: "kickoff − 1 h",
  market: { p: 0.5, asOf: T - 5 },
  models,
  synthesis: {
    p: synthP,
    version: "syn-x",
    evidence: false,
    interval: [synthP, synthP] as [number, number],
  },
});

describe("compareFrom", () => {
  it("lists the market, every model and the synthesis with gaps in points and log-odds", () => {
    const c = compareFrom(input());
    assert.deepEqual(
      c.rows.map((r) => r.kind),
      ["market", "model", "model", "model", "synthesis"],
    );
    const a = c.rows.find((r) => r.name === "a");
    assert.ok(a && Math.abs((a.gapPoints ?? 0) - 10) < 1e-9);
    assert.ok(Math.abs((a.gapLogit ?? 0) - Math.log(0.6 / 0.4)) < 1e-9);
    assert.equal(a.verdict, "market is more reliable");
  });

  it("says which models side with the market and which against, and the spread", () => {
    const c = compareFrom(input());
    assert.deepEqual(c.withMarket, ["c"]);
    assert.deepEqual(c.above, ["a"]);
    assert.deepEqual(c.below, ["b"]);
    assert.ok(c.spread && Math.abs(c.spread.range - 0.2) < 1e-9);
    assert.equal(c.eligibleAgree, null);
  });

  it("refuses a forecast newer than as_of and lists missing forecasts", () => {
    const c = compareFrom(input([model("a", 0.6, { asOf: T + 1 }), model("b", null)]));
    assert.deepEqual(c.noForecast.sort(), ["a", "b"]);
  });

  it("says whether eligible models agree with each other", () => {
    const c = compareFrom(
      input([
        model("a", 0.6, { eligible: true, weight: 0.2 }),
        model("b", 0.62, { eligible: true, weight: 0.1 }),
      ]),
    );
    assert.equal(c.eligibleAgree, true);
  });

  it("without a market compares models with no gaps", () => {
    const c = compareFrom({ ...input(), market: null });
    assert.ok(c.rows.every((r) => r.gapLogit === null));
  });
});

describe("slate", () => {
  it("sorts by the size of the synthesis gap, then the largest model gap", () => {
    const g1 = { ...compareFrom(input([model("a", 0.55)])), gameId: "g1" };
    const g2 = { ...compareFrom(input([model("a", 0.75)])), gameId: "g2" };
    const g3 = { ...compareFrom(input([model("a", 0.5)], 0.6)), gameId: "g3" };
    assert.deepEqual(
      slate([g1, g2, g3]).map((l) => l.gameId),
      ["g3", "g2", "g1"],
    );
    assert.equal(slate([g1])[0].evidence, false);
  });
});
