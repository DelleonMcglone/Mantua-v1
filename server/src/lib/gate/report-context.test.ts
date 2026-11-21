/**
 * Task 011 — the context sections of the Stage 1 report: calibration,
 * disagreement patterns, production status and the integrity summary.
 * Every number is sourced; results that use an excluded input show
 * direction only; every prospective line and every exclusion is listed.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unsourced } from "./sourced.ts";
import {
  disagreementSection,
  integritySection,
  statusSection,
  type GateAudits,
  type ProdAudit,
  type Prospective,
} from "./report-context.ts";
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
  it("is fully sourced", () => assert.deepEqual(unsourced(md), []));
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

describe("statusSection", () => {
  const prod: ProdAudit = {
    ...S("prod"),
    readOnly: true,
    afterKickoff: 0,
    unmappedVersions: [],
    triggers: [{ table: "t", trigger: "t_immutable", enabled: "O" }],
    outcomes: { n: 1, first: "2026-11-20 09:58" },
    runLog: { n: 0 },
    lifecycle: { events: 23, serving: { model: "v_fix_structural", version: "task-003+x" } },
    shadowRerun: { identical: true },
    shadow: {
      candidates: [
        {
          model: "shadow-elo",
          interim: true,
          recommend: false,
          decisions: [{ decision: "kickoff − 24 h", scored: 30, coverage: 1 }],
        },
      ],
    },
  };
  const pros: Prospective = {
    ...S("pros"),
    lines: [
      {
        model: "elo",
        version: "1.0.0+x",
        decision: "report",
        scored: 1,
        withDecisionMarket: 0,
        status: {
          outcome: "interim (0 of 1385)",
          marketMoreReliable: "interim (0 of 849)",
          clv: "interim (0 of 300)",
        },
      },
      {
        model: "qb",
        version: "1.0.0+x",
        decision: "inactives",
        scored: 1,
        withDecisionMarket: 0,
        status: {
          outcome: "interim (0 of 1385)",
          marketMoreReliable: "interim (0 of 849)",
          clv: "interim (0 of 300)",
        },
      },
    ],
  };
  const md = statusSection(prod, pros);
  it("lists every prospective line and every shadow candidate, sourced", () => {
    assert.match(md, /\| elo \|/);
    assert.match(md, /\| qb \|/);
    assert.match(md, /shadow-elo/);
    assert.match(md, /v_fix_structural/);
    assert.deepEqual(unsourced(md), []);
  });
});

describe("integritySection", () => {
  const audits: GateAudits = {
    static: {
      ...S("static"),
      registry: { runs: 19, vaultSeasonUses: [] },
      vault: { pass: true, evaluations: 1, reproductions: 1 },
      prereg: [{ plan: "p", runs: 2, pass: true }],
      fdr: {
        v: {
          verdictFamily: { size: 84, maxDiff: 1e-13 },
          segmentFamily: { size: 644, maxDiff: 1e-13 },
          pass: true,
        },
      },
      frozenHashes: { a: { same: true } },
    },
    lookahead: {
      ...S("look"),
      pairs: 20,
      checks: 280,
      failures: 14,
      synthesis: { n: 20, pass: 20 },
    },
    reproduction: { ...S("repro"), identical: false, differences: 30, verdictChanged: 0 },
  };
  const md = integritySection(audits, EXCL);
  it("lists every exclusion and the non-identical reproduction plainly", () => {
    assert.match(md, /qb/);
    assert.match(md, /not identical/);
    assert.deepEqual(unsourced(md), []);
  });
});
