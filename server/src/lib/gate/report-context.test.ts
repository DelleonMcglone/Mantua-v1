/**
 * Task 011 — the disagreement and calibration sections of the Stage 1
 * report: every number is sourced, and a result that uses an excluded
 * input shows direction only.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unsourced } from "./sourced.ts";
import { disagreementSection } from "./report-disagreement.ts";
import { calibrationSection, type DevCalibration } from "./report-calibration.ts";
import type { Exclusion } from "./exclusions.ts";

const S = (id: string) => ({ runId: id, path: `benchmarks/${id}/run.json` });
const EXCL: Exclusion[] = [{ model: "qb", mode: "kickoff − 1 h", reason: "look-ahead: starters" }];

const cell = (decision: string, judgement: string) => ({
  decision,
  category: "structural",
  dominant: "team rating",
  n: 100,
  lossDiff: { mean: 0.0512345, lo: 0.04, hi: 0.06 },
  clvN: 50,
  clv: { mean: 0.001, lo: -0.002, hi: 0.004 },
  judgement,
});

describe("disagreementSection", () => {
  const md = disagreementSection(
    [
      cell("kickoff − 24 h", "model lost to the market"),
      cell("kickoff − 1 h", "model lost to the market"),
    ],
    S("explain"),
    EXCL,
  );
  it("withholds magnitudes at a decision time that pools an excluded input", () => {
    const rows = md.split("\n").filter((l) => l.startsWith("| kickoff"));
    assert.equal(rows.length, 2);
    assert.match(rows[0], /0\.0512/);
    assert.doesNotMatch(rows[1], /0\.0512/);
  });
  it("is fully sourced", () => {
    assert.deepEqual(unsourced(md), []);
  });
});

describe("calibrationSection", () => {
  const dev: DevCalibration = {
    ...S("cal"),
    comparison: [
      {
        forecaster: "qb",
        kind: "specialist",
        decision: "kickoff − 1 h",
        seasons: "2021–2025",
        n: 1420,
        brier: 0.2234567,
        deltaBrierVsMarket: { mean: 0.009, lo: 0.005, hi: 0.013 },
        slope: 1.01,
        slopeCi: [0.9, 1.1],
        verdict: "well calibrated",
      },
      {
        forecaster: "elo",
        kind: "specialist",
        decision: "kickoff − 1 h",
        seasons: "2021–2025",
        n: 1420,
        brier: 0.22,
        deltaBrierVsMarket: { mean: 0.012, lo: 0.007, hi: 0.017 },
        slope: 1.0,
        slopeCi: [0.9, 1.1],
        verdict: "well calibrated",
      },
    ],
  };
  const md = calibrationSection(null, dev, null, EXCL);
  it("withholds an excluded forecaster's numbers and is sourced", () => {
    const qb = md.split("\n").find((l) => l.startsWith("| qb |")) ?? "";
    assert.doesNotMatch(qb, /0\.2234/);
    assert.deepEqual(unsourced(md), []);
  });
});
