import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { infoBeyondMarket, verdictOf, type InfoRow } from "./info-test.ts";
import { logisticSe } from "../calibration/logistic.ts";
import { disagreementCorrelation, errorCorrelation, pearson, redundantPairs } from "./diversity.ts";
import { REGISTRY } from "./registry.ts";

const rowsWith = (informative: boolean): InfoRow[] => {
  const out: InfoRow[] = [];
  for (const season of [2018, 2019, 2020, 2021, 2022])
    for (let i = 0; i < 400; i += 1) {
      const m = ((i % 17) - 8) / 8; // market log-odds
      const s = (((i * 13) % 11) - 5) / 5; // independent signal
      const z = m + (informative ? 1.2 * s : 0);
      const y: 0 | 1 = (i * 7919 + season * 31) % 1000 < (1 / (1 + Math.exp(-z))) * 1000 ? 1 : 0;
      out.push({
        gameId: `${String(season)}-${String(i)}`,
        season,
        y,
        market: 1 / (1 + Math.exp(-m)),
        signal: s,
      });
    }
  return out;
};

void describe("infoBeyondMarket (Task 005)", () => {
  void it("an informative signal: coefficient > 0 with an interval above 0, log loss falls, 'adds information'", () => {
    const r = infoBeyondMarket(rowsWith(true), [2021, 2022], 2018, 7);
    assert.ok(r.coefficient && r.coefficient.lo > 0, JSON.stringify(r.coefficient));
    assert.ok(r.deltaLogLoss && r.deltaLogLoss.hi < 0);
    assert.equal(r.verdict, "adds information");
    assert.equal(r.n, 800);
  });
  void it("a signal the outcomes never used: no measurable value", () => {
    assert.equal(
      infoBeyondMarket(rowsWith(false), [2021, 2022], 2018, 7).verdict,
      "no measurable value",
    );
  });
  void it("verdicts come from the interval alone", () => {
    assert.equal(verdictOf({ mean: 0.01, lo: 0.002, hi: 0.02 }), "harmful");
    assert.equal(verdictOf(null), "no measurable value");
  });
  void it("Fisher standard error, hand-checked: intercept-only fit on n games at rate p → 1 / √(n p (1 − p))", () => {
    const x = Array.from({ length: 400 }, () => [1]);
    const beta = [Math.log(0.25 / 0.75)];
    const se = logisticSe(x, beta);
    assert.ok(se && Math.abs(se[0] - 1 / Math.sqrt(400 * 0.25 * 0.75)) < 1e-9);
  });
});

void describe("diversity", () => {
  void it("pearson, hand-checked", () => {
    assert.ok(Math.abs(pearson([1, 2, 3], [2, 4, 6]) - 1) < 1e-12);
    assert.ok(Math.abs(pearson([1, 2, 3], [3, 2, 1]) + 1) < 1e-12);
  });
  const a = new Map([
    ["g1", 0.7],
    ["g2", 0.4],
    ["g3", 0.6],
    ["g4", 0.2],
  ]);
  const b = new Map([
    ["g1", 0.71],
    ["g2", 0.41],
    ["g3", 0.61],
    ["g4", 0.21],
    ["g5", 0.5],
  ]);
  const market = new Map([
    ["g1", 0.6],
    ["g2", 0.5],
    ["g3", 0.55],
    ["g4", 0.3],
  ]);
  void it("matrices use the common games only; near-copies are flagged redundant", () => {
    const e = errorCorrelation(
      new Map([
        ["a", a],
        ["b", b],
      ]),
      new Map([
        ["g1", 1],
        ["g2", 0],
        ["g3", 1],
        ["g4", 0],
        ["g5", 1],
      ]),
    );
    assert.equal(e.n, 4);
    const d = disagreementCorrelation(
      new Map([
        ["a", a],
        ["b", b],
      ]),
      market,
    );
    assert.ok(d.r[0][1] > 0.99);
    assert.deepEqual(
      redundantPairs(d).map(([x, y]) => [x, y]),
      [["a", "b"]],
    );
  });
});

void describe("registry", () => {
  void it("three independent models and five specialists, unique names, none reads the market", () => {
    assert.equal(REGISTRY.filter((r) => r.kind === "independent").length, 3);
    assert.equal(REGISTRY.filter((r) => r.kind === "specialist").length, 5);
    assert.equal(new Set(REGISTRY.map((r) => r.name)).size, REGISTRY.length);
    assert.equal(REGISTRY.filter((r) => String(r.usesMarket) !== "false").length, 0);
    assert.ok(REGISTRY.every((r) => r.inputs.every((i) => !/odds|market|line|price/i.test(i))));
  });
});
