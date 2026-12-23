import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  approvedIdentities,
  eligibleProbability,
  parseEligibility,
  approvedSignal,
  decisionOf,
  readEligibility,
  type Eligibility,
} from "./signal.ts";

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

void describe("signal provenance at the EV boundary", () => {
  const approved = entry("specialist", "kickoff − 24 h", "approved");
  const asOf = K - 2 * H;
  const good = {
    source: "signal" as const,
    signal: "specialist",
    version: "1",
    asOf,
    evidence: true,
    pHome: 0.8,
    samples: [0.75, 0.85],
  };
  void it("the audit excludes the baseline and identifies the exact approved version", () => {
    assert.deepEqual(approvedIdentities(readEligibility()), []);
    assert.deepEqual(
      approvedIdentities([
        approved,
        approved,
        { ...approved, status: "interim", version: "2" },
        entry("market consensus", "every decision time", "approved"),
      ]),
      ["specialist@1"],
    );
  });
  void it("requires a unique, scoped and versioned entry", async () => {
    for (const list of [
      readEligibility(),
      [approved, approved],
      [{ ...approved, version: "" }],
      [{ ...approved, status: "interim" }],
      [{ ...approved, segments: ["other"] }],
    ]) {
      assert.equal(
        await eligibleProbability(list, "g", K, asOf, () => assert.fail("must not load")),
        null,
      );
    }
  });
  void it("refuses inconsistent documents and synthetic approvals", () => {
    const doc = {
      schema: "stage2-signal-eligibility/1",
      approvedModels: 1,
      signals: [
        {
          ...approved,
          kind: "specialist",
          integrity: "clean",
          vaultVerdict: "market is more reliable",
        },
      ],
    };
    assert.deepEqual(parseEligibility(doc), []);
    assert.deepEqual(parseEligibility({ ...doc, signals: [] }), []);
    assert.deepEqual(parseEligibility({ ...doc, signals: [null] }), []);
  });
  void it("checks the loaded version, window, evidence and distribution", async () => {
    for (const change of [
      { version: "experimental" },
      { signal: "market consensus" },
      { evidence: false },
      { asOf: asOf + 1 },
      { asOf: K - 26 * H },
      { pHome: NaN },
      { samples: [] },
      { samples: [0.1, 1.1] },
    ]) {
      assert.equal(
        await eligibleProbability([approved], "g", K, asOf, () =>
          Promise.resolve({ ...good, ...change }),
        ),
        null,
      );
    }
    assert.deepEqual(
      await eligibleProbability([approved], "g", K, asOf, () => Promise.resolve(good)),
      good,
    );
  });
});
