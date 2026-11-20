/**
 * Task 009 — the structured explanation and its summary: every number and
 * every named reason in the summary traces to the structured output; the
 * summary states the evidence flag, never recommends a trade, and ends
 * with the pre-registered advice; "all agree" is said briefly.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decomposeGap } from "./attribution.ts";
import { compareFrom } from "./compare.ts";
import { explain } from "./explain.ts";
import { untraceable } from "./faithful.ts";
import type { Cell } from "./track-record.ts";

const T = 1_000;
const terms = (strength: number, qb: number) => [
  { factor: "team strength" as const, source: "elo", value: strength },
  { factor: "QB availability" as const, source: "qbAdj", value: qb },
];
const comparison = (pModel: number, evidence = false) =>
  compareFrom({
    gameId: "g",
    asOf: T,
    decision: "kickoff − 24 h",
    market: { p: 0.5, asOf: T - 5 },
    models: [
      {
        model: "qb",
        p: pModel,
        asOf: T - 10,
        verdict: "market is more reliable",
        weight: 0,
        eligible: false,
      },
    ],
    synthesis: { p: 0.5, version: "syn-x", evidence, interval: [0.5, 0.5] },
  });
const cell: Cell = {
  decision: "kickoff − 24 h",
  category: "valuation difference",
  dominant: "QB availability",
  n: 140,
  lossDiff: { mean: 0.012, lo: 0.003, hi: 0.021 },
  clvN: 30,
  clv: { mean: -0.01, lo: -0.03, hi: 0.01 },
  judgement: "model lost to the market",
};
const build = (qb: number, unconfirmed: { factor: "QB availability"; note: string }[] = []) => {
  const logit = 0.1 + qb;
  const p = 1 / (1 + Math.exp(-logit));
  return explain({
    comparison: comparison(p),
    models: [
      {
        gap: decomposeGap(
          { model: "qb", logit, terms: terms(0.1, qb) },
          { logit: 0, terms: terms(0.1, -0.1) },
        ),
        inputs: new Set(["team strength", "QB availability"] as const),
        move: null,
        unconfirmed,
      },
    ],
    cells: [cell],
    version: { explanation: "exp-1", synthesis: "syn-x" },
  });
};

describe("explain", () => {
  it("classifies, attaches the track record and ends with defer when the record says the model lost", () => {
    const e = build(-0.5);
    assert.deepEqual(
      e.models[0].classification.labels.map((l) => l.category),
      ["valuation difference"],
    );
    assert.equal(e.models[0].records[0]?.judgement, "model lost to the market");
    assert.equal(e.advice, "defer to the market");
    assert.match(e.summary, /evidence flag is off/);
    assert.match(e.summary, /Defer to the market\.$/);
  });

  it("says 'wait for more information' when an unconfirmed input fires at kickoff − 24 h", () => {
    const e = build(-0.5, [
      { factor: "QB availability", note: "home starter listed Questionable" },
    ]);
    assert.equal(e.advice, "wait for more information");
  });

  it("says briefly when every model agrees with the market", () => {
    const e = build(-0.05);
    assert.match(e.summary, /Every model is within 0\.20 log-odds of the market/);
  });

  it("every number and named reason in the summary traces to the structured output", () => {
    for (const qb of [-0.5, -0.05, 0.6]) {
      const e = build(qb);
      assert.deepEqual(untraceable(e.summary, e), [], e.summary);
    }
  });

  it("catches an invented number or reason, and any trade recommendation", () => {
    const e = build(-0.5);
    assert.ok(
      untraceable(`${e.summary} The QB missed practice; 37.5% of sharps agree.`, e).length > 0,
    );
    assert.ok(untraceable(`${e.summary} Bet the home side.`, e).length > 0);
  });
});
