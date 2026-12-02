/**
 * Task 011 — the evidence each Stage 2 eligibility entry is judged on:
 * one entry per vault line with its frozen version, its integrity from
 * the look-ahead exclusions, its prospective power from the production
 * record, plus the synthesis versions (market only) and any shadow
 * candidate without a vault verdict.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evidenceFor } from "./eligibility-evidence.ts";
import { eligibility } from "./eligibility.ts";

const vault = {
  runId: "vault-x",
  path: "benchmarks/vault-x/run.json",
  frozen: [
    { name: "elo", version: "1.0.0+abc" },
    { name: "qb", version: "1.0.0+abc" },
  ],
  lines: [
    {
      model: "elo",
      kind: "specialist",
      mode: "kickoff − 24 h",
      adjusted: { verdict: "market is more reliable" },
    },
    {
      model: "qb",
      kind: "specialist",
      mode: "kickoff − 1 h",
      adjusted: { verdict: "adds information beyond market" },
    },
  ],
};
const prospective = {
  runId: "pros",
  path: "benchmarks/pros/run.json",
  lines: [
    { model: "elo", decision: "report", status: { outcome: "interim (0 of 1385)" } },
    { model: "qb", decision: "inactives", status: { outcome: "interim (0 of 1385)" } },
  ],
};

describe("evidenceFor", () => {
  const ev = evidenceFor({
    vault,
    exclusions: [{ model: "qb", mode: "kickoff − 1 h", reason: "look-ahead: recorded starters" }],
    prospective,
    synthesis: {
      runId: "syn",
      path: "benchmarks/syn/run.json",
      versions: [{ decision: "kickoff − 24 h", id: "syn-1" }],
    },
    shadow: [{ signal: "shadow-elo", version: "elo-shadow-1", evidence: "docs/decisions/x.md" }],
  });

  it("builds one entry per vault line with its frozen version and source", () => {
    const elo = ev.find((e) => e.signal === "elo");
    assert.ok(elo);
    assert.equal(elo.version, "1.0.0+abc");
    assert.equal(elo.vaultVerdict, "market is more reliable");
    assert.equal(elo.evidence, "benchmarks/vault-x/run.json lines[0]");
    assert.deepEqual(elo.prospective, { powered: false, consistent: true });
  });

  it("marks an excluded line and lets the rules refuse it even with a positive verdict", () => {
    const qb = ev.find((e) => e.signal === "qb");
    assert.ok(qb);
    assert.equal(qb.integrity, "excluded: look-ahead: recorded starters");
    const out = eligibility(ev);
    assert.equal(out.signals.find((s) => s.signal === "qb")?.status, "not approved");
  });

  it("lists the synthesis as market only and a shadow candidate without a vault verdict", () => {
    const out = eligibility(ev);
    const syn = out.signals.find((s) => s.signal === "synthesis");
    assert.match(syn?.kind ?? "", /^synthesis \(market only\)/);
    assert.equal(syn?.status, "not approved");
    assert.equal(out.signals.find((s) => s.signal === "shadow-elo")?.status, "not approved");
    assert.equal(out.approvedModels, 0);
    assert.equal(out.signals.at(-1)?.signal, "market consensus");
  });
});
