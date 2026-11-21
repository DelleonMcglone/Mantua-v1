/**
 * Task 011 — the production status and integrity sections of the Stage 1
 * report: every prospective line, shadow candidate and exclusion is
 * listed, the non-identical reproduction is said plainly, and every
 * number is sourced.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unsourced } from "./sourced.ts";
import { statusSection, type ProdAudit, type Prospective } from "./report-status.ts";
import { integritySection, type GateAudits } from "./report-integrity.ts";
import type { Exclusion } from "./exclusions.ts";

const S = (id: string) => ({ runId: id, path: `benchmarks/${id}/run.json` });
const EXCL: Exclusion[] = [{ model: "qb", mode: "kickoff − 1 h", reason: "look-ahead: starters" }];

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
    reproduction: {
      ...S("repro"),
      differences: 30,
      notReproduced: ["efficiency"],
      qOnly: 10,
      verdictChanged: 0,
    },
  };
  const md = integritySection(audits, EXCL);
  it("lists every exclusion and the non-identical reproduction plainly", () => {
    assert.match(md, /qb/);
    assert.match(md, /not identical, fails the 1e−12 rule for efficiency/);
    assert.deepEqual(unsourced(md), []);
  });
});
