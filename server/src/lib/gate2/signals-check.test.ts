/**
 * Task 029 — integrity check 1, signals: a seeded sample of 20 slate
 * results, each resting only on approved signals. With no approved signal
 * (D-163), every EV reads "no approved signal" (or "not evaluable"),
 * nothing is Actionable and no size is recommended.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sampleOf, signalViolations, type SignalResult } from "./signals-check.ts";

const r = (o: Partial<SignalResult> = {}): SignalResult => ({
  contractId: "C",
  call: "Pass",
  signal: { approved: false, source: "market consensus" },
  evLabel: "no approved signal",
  sizeContracts: 0,
  ...o,
});

void describe("signals (Task 029, check 1)", () => {
  it("draws the same 20 with the same seed, all when fewer", () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const a = sampleOf(items, 20, 20261123);
    assert.equal(a.length, 20);
    assert.deepEqual(a, sampleOf(items, 20, 20261123));
    assert.equal(new Set(a).size, 20);
    assert.notDeepEqual(a, sampleOf(items, 20, 1));
    assert.deepEqual(sampleOf([3, 1], 20, 7).sort(), [1, 3]);
  });

  it("passes consensus-only results and names each leak of an unapproved signal", () => {
    const none: readonly string[] = [];
    assert.deepEqual(signalViolations([r(), r({ evLabel: "not evaluable" })], none), []);
    const v = (x: Partial<SignalResult>) => signalViolations([r(x)], none).map((y) => y.reason);
    assert.deepEqual(v({ signal: { approved: true, source: "elo" } }), [
      "uses a signal that is not approved: elo",
    ]);
    assert.deepEqual(v({ evLabel: "positive" }), [
      "EV is labelled positive without an approved signal",
    ]);
    assert.deepEqual(v({ sizeContracts: 5 }), ["a size is recommended without an approved signal"]);
    assert.deepEqual(v({ call: "Actionable" }), ["Actionable without an approved signal"]);
  });

  it("accepts a signal the eligibility list approves", () => {
    const x = r({
      signal: { approved: true, source: "elo" },
      evLabel: "positive",
      sizeContracts: 3,
      call: "Actionable",
    });
    assert.deepEqual(signalViolations([x], ["elo"]), []);
  });
});
