/**
 * Task 010 — the pre-registered promotion criteria, automatic demotion and
 * the monitoring alerts on synthetic evidence: interim until the sample
 * and period are met, every check must pass at both decision times, a
 * vault contradiction blocks the recommendation, a recommendation is never
 * a promotion; demotion only beyond the severe thresholds.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { monitorAlerts } from "./alerts.ts";
import { evaluateCriteria, type DecisionEvidence } from "./criteria.ts";
import { severeDemotion } from "./demotion.ts";

const ok: DecisionEvidence = {
  decision: "kickoff − 1 h",
  n: 900,
  fullSeason: true,
  coverage: 0.995,
  failureRate: 0.002,
  openCritical: 0,
  slopeCi: [0.85, 1.12],
  vsProduction: { mean: -0.006, lo: -0.01, hi: -0.002 },
  biasFixed: false,
  vsMarket: { mean: 0.004, lo: -0.002, hi: 0.01 },
  productionVsMarket: { mean: 0.01, lo: 0.004, hi: 0.016 },
  vault: { vsMarketMean: 0.015, slopeCi: [0.8, 1.2] },
};
const both = (e: Partial<DecisionEvidence> = {}) => [
  ok,
  { ...ok, decision: "kickoff − 24 h", ...e },
];

describe("evaluateCriteria", () => {
  it("recommends only when every check holds at both decision times, and never promotes", () => {
    const r = evaluateCriteria(both());
    assert.equal(r.recommend, true);
    assert.equal(r.promoted, false);
  });
  it("is interim and recommends nothing before 849 games or a full season", () => {
    assert.equal(evaluateCriteria(both({ n: 848 })).interim, true);
    assert.equal(evaluateCriteria(both({ n: 848 })).recommend, false);
    assert.equal(evaluateCriteria(both({ fullSeason: false })).recommend, false);
  });
  it("fails on coverage, failures, open criticals or calibration", () => {
    for (const bad of [
      { coverage: 0.98 },
      { failureRate: 0.02 },
      { openCritical: 1 },
      { slopeCi: [1.05, 1.4] as [number, number] },
    ])
      assert.equal(evaluateCriteria(both(bad)).recommend, false, JSON.stringify(bad));
  });
  it("not worse is not enough to replace production without an improvement or a fixed bias", () => {
    const equal = { vsProduction: { mean: 0, lo: -0.004, hi: 0.002 } };
    assert.equal(evaluateCriteria(both(equal)).recommend, false);
    assert.equal(
      evaluateCriteria([
        { ...ok, ...equal, biasFixed: true },
        { ...ok, decision: "kickoff − 24 h", ...equal, biasFixed: true },
      ]).recommend,
      true,
    );
  });
  it("a live result far better than the vault blocks the recommendation pending investigation", () => {
    const r = evaluateCriteria(both({ vsMarket: { mean: -0.03, lo: -0.04, hi: -0.02 } }));
    assert.equal(r.recommend, false);
    assert.ok(r.notes.some((n) => /contradicts the vault/.test(n)));
  });
  it("notes the market alternative when both lose to the market", () => {
    const r = evaluateCriteria(both({ vsMarket: { mean: 0.01, lo: 0.004, hi: 0.016 } }));
    assert.ok(r.notes.some((n) => /market consensus as production/.test(n)));
  });
});

describe("severeDemotion", () => {
  it("fires only beyond the severe thresholds over 200 games", () => {
    assert.equal(
      severeDemotion({ n: 200, vsMarket: { mean: 0.12, lo: 0.06, hi: 0.18 }, slopeCi: [0.8, 1.1] })
        .demote,
      true,
    );
    assert.equal(
      severeDemotion({ n: 200, vsMarket: { mean: 0.07, lo: 0.03, hi: 0.11 }, slopeCi: [0.8, 1.1] })
        .demote,
      false,
    );
    assert.equal(severeDemotion({ n: 200, vsMarket: null, slopeCi: [2.1, 3] }).demote, true);
    assert.equal(
      severeDemotion({ n: 150, vsMarket: { mean: 0.2, lo: 0.1, hi: 0.3 }, slopeCi: null }).demote,
      false,
    );
  });
});

describe("monitorAlerts", () => {
  it("raises the documented operational, drift and early-warning alerts", () => {
    const a = monitorAlerts({
      model: "cand",
      decision: "kickoff − 1 h",
      failedRuns: 1,
      consecutiveFailures: 3,
      weeklyCoverage: 0.9,
      slowRuns: 1,
      inputErrors: 2,
      recent: { n: 100, slope: 1.8, ece: 0.03 },
      vsProduction: { n: 120, mean: 0.03, lo: 0.01, hi: 0.05 },
    });
    const ids = a.map((x) => `${x.id}:${x.severity}`).sort();
    assert.deepEqual(ids, [
      "calibration-drift:warn",
      "input-errors:warn",
      "repeated-failures:critical",
      "run-failed:warn",
      "slow-run:warn",
      "worse-than-production:warn",
    ]);
  });
});
