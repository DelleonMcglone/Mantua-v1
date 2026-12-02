import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { approvedSignal, decisionOf, readEligibility, type Eligibility } from "./signal.ts";

const K = Date.parse("2026-11-22T18:00:00Z");
const H = 3_600_000;
const entry = (signal: string, decision: string, status: string, segments: string[] = ["all"]) => ({
  signal,
  decision,
  status,
  segments,
  version: "1",
});

void describe("decisionOf (Task 014)", () => {
  void it("maps as_of to the eligibility list's decision times", () => {
    assert.deepEqual(
      [
        decisionOf(K - 30 * H, K),
        decisionOf(K - 24 * H, K),
        decisionOf(K - 2 * H, K),
        decisionOf(K - H, K),
        decisionOf(K, K),
      ],
      ["early", "kickoff − 24 h", "kickoff − 24 h", "kickoff − 1 h", "in play"],
    );
  });
});

void describe("approvedSignal: an unapproved signal is never used", () => {
  const list: Eligibility = [
    entry("elo", "kickoff − 24 h", "not approved"),
    entry("market consensus", "every decision time", "approved"),
    entry("synthesis", "kickoff − 1 h", "approved", ["divisional"]),
    entry("synthesis", "kickoff − 24 h", "approved"),
  ];
  void it("the market consensus is the baseline, never 'an approved signal'", () => {
    assert.equal(approvedSignal(list, "kickoff − 1 h", "non-divisional"), null);
  });
  void it("a signal approved for another decision time or segment is not used", () => {
    assert.equal(approvedSignal(list, "early", "all"), null);
    assert.equal(approvedSignal(list, "kickoff − 1 h", "divisional")?.signal, "synthesis");
    assert.equal(approvedSignal(list, "kickoff − 24 h", "anything")?.signal, "synthesis");
  });
  void it("a not-approved signal is never returned, whatever the decision", () => {
    assert.equal(
      approvedSignal([entry("elo", "kickoff − 24 h", "not approved")], "kickoff − 24 h", "all"),
      null,
    );
  });
});

void describe("readEligibility (the committed Task 011 list, D-163)", () => {
  void it("today the list approves no model signal at any decision time", () => {
    const list = readEligibility();
    assert.ok(list.length > 0);
    for (const d of ["kickoff − 24 h", "kickoff − 1 h"] as const)
      assert.equal(approvedSignal(list, d, "all"), null);
  });
  void it("an unreadable list fails closed: no approved signal", () => {
    assert.deepEqual(readEligibility(new URL("file:///nonexistent/eligibility.json")), []);
  });
});
