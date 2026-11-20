/**
 * Task 008 — the inclusion gate: only a Task 007 verdict of "adds
 * information beyond market" at the same decision time admits a model;
 * every other candidate is excluded with its reason and the report id.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inclusionGate } from "./gate.ts";

const line = (model: string, mode: string, verdict: string) => ({
  model,
  mode,
  adjusted: { verdict },
});

const LINES = [
  line("efficiency", "kickoff − 1 h", "adds information beyond market"),
  line("efficiency", "kickoff − 24 h", "market is more reliable"),
  line("qb", "kickoff − 1 h", "no measurable information"),
  line("rest", "kickoff − 1 h", "insufficient data"),
];

describe("inclusionGate", () => {
  it("admits only 'adds information beyond market' at the same decision time", () => {
    const g = inclusionGate(LINES, ["efficiency", "qb", "rest"], "kickoff − 1 h", "vault-x");
    assert.deepEqual(g.eligible, ["efficiency"]);
    assert.equal(g.reportId, "vault-x");
    assert.deepEqual(
      g.excluded.map((e) => e.model),
      ["qb", "rest"],
    );
    assert.match(g.excluded[0].reason, /no measurable information/);
    assert.match(g.excluded[0].reason, /vault-x/);
  });

  it("does not carry a verdict across decision times", () => {
    const g = inclusionGate(LINES, ["efficiency"], "kickoff − 24 h", "vault-x");
    assert.deepEqual(g.eligible, []);
    assert.match(g.excluded[0].reason, /market is more reliable/);
  });

  it("excludes a candidate with no verdict at all", () => {
    const g = inclusionGate(LINES, ["home"], "kickoff − 1 h", "vault-x");
    assert.deepEqual(g.eligible, []);
    assert.match(g.excluded[0].reason, /no Task 007 verdict/);
  });

  it("with no eligible model, every candidate is excluded", () => {
    const g = inclusionGate(LINES, ["qb", "rest"], "kickoff − 1 h", "vault-x");
    assert.equal(g.eligible.length, 0);
    assert.equal(g.excluded.length, 2);
  });
});
