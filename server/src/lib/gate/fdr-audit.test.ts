/**
 * Task 011 — the FDR audit on a tiny evidence run: q-values recomputed
 * per planned family must match the stored ones, and every verdict and
 * segment reading must follow from the rules; a tampered q is caught.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { benjaminiHochberg } from "./bh-check.ts";
import { fdrAudit } from "./fdr-audit.ts";

const raw = [0.001, 0.2, 0.01, 0.5, 0.03, 0.9];
const q = benjaminiHochberg(raw);
const line = (i: number, verdict: string) => ({
  model: `m${String(i)}`,
  mode: "kickoff − 1 h",
  coverage: { withMarket: 500 },
  gain: { logLoss: { mean: i === 0 ? -0.01 : 0.01 } },
  paired: { logLoss: { mean: 0.02 } },
  adjusted: {
    raw: { encompassing: raw[i * 3], gain: raw[i * 3 + 1], paired: raw[i * 3 + 2] },
    q: { encompassing: q[i * 3], gain: q[i * 3 + 1], paired: q[i * 3 + 2] },
    verdict,
  },
});

describe("fdrAudit", () => {
  const run = {
    minN: 200,
    lines: [line(0, "market is more reliable"), line(1, "no measurable information")],
    segmentMap: [],
  };

  it("recomputes the verdict family and checks each verdict against the rules", () => {
    const a = fdrAudit(run);
    assert.equal(a.verdictFamily.size, 6);
    assert.equal(a.verdictFamily.maxDiff < 1e-12, true);
    assert.deepEqual(a.verdictMismatches, []);
  });

  it("catches a tampered q-value and a verdict that does not follow", () => {
    const bad = structuredClone(run);
    bad.lines[0].adjusted.q.paired = 0.9;
    bad.lines[1].adjusted.verdict = "adds information beyond market";
    const a = fdrAudit(bad);
    assert.ok(
      a.verdictFamily.maxDiff > 0.1,
      "the tampered q no longer matches the recomputed family",
    );
    assert.equal(
      a.verdictMismatches.length,
      1,
      "verdicts are re-derived from raw p, so only the tampered verdict mismatches",
    );
    assert.equal(a.pass, false);
  });
});
