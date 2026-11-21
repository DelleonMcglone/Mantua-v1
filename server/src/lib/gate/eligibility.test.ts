/**
 * Task 011 — the Stage 2 signal eligibility list under the pre-registered
 * rules: approved only for a vault "adds information" verdict with clean
 * integrity and a powered, consistent prospective record; interim when the
 * prospective record is underpowered or the vault had insufficient data;
 * not approved otherwise or when integrity excluded the result; market
 * consensus always approved; a market-only synthesis listed as such.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eligibility, type SignalEvidence } from "./eligibility.ts";

const ev = (over: Partial<SignalEvidence> = {}): SignalEvidence => ({
  signal: "m",
  version: "1",
  kind: "model",
  decision: "kickoff − 1 h",
  vaultVerdict: "adds information beyond market",
  integrity: "clean",
  prospective: { powered: true, consistent: true },
  evidence: "vault-007",
  segments: ["all"],
  ...over,
});

describe("eligibility", () => {
  it("approves only a clean, vault-positive signal with a powered, consistent prospective record", () => {
    assert.equal(eligibility([ev()]).signals[0].status, "approved");
    assert.equal(
      eligibility([ev({ prospective: { powered: false, consistent: true } })]).signals[0].status,
      "interim",
    );
    assert.equal(
      eligibility([ev({ prospective: { powered: true, consistent: false } })]).signals[0].status,
      "not approved",
    );
  });

  it("refuses market-more-reliable, no-information and integrity-excluded results", () => {
    for (const o of [
      { vaultVerdict: "market is more reliable" },
      { vaultVerdict: "no measurable information" },
      { integrity: "excluded: look-ahead" },
    ])
      assert.equal(eligibility([ev(o)]).signals[0].status, "not approved", JSON.stringify(o));
  });

  it("insufficient data is interim, not approved", () => {
    assert.equal(
      eligibility([ev({ vaultVerdict: "insufficient data" })]).signals[0].status,
      "interim",
    );
  });

  it("always lists market consensus as approved, and says Stage 2 uses it when nothing else is approved", () => {
    const l = eligibility([ev({ vaultVerdict: "market is more reliable" })]);
    const m = l.signals.find((s) => s.signal === "market consensus");
    assert.equal(m?.status, "approved");
    assert.match(l.stage2, /market consensus/);
    assert.equal(l.approvedModels, 0);
  });

  it("a market-only synthesis is listed as market consensus, not as a model signal", () => {
    const l = eligibility([
      ev({ signal: "synthesis", kind: "synthesis (market only)", vaultVerdict: null }),
    ]);
    assert.equal(l.signals.find((s) => s.signal === "synthesis")?.status, "not approved");
    assert.match(
      l.signals.find((s) => s.signal === "synthesis")?.reason ?? "",
      /equals the market consensus/,
    );
  });
});
