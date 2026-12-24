import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input } from "./extract-fake.ts";
import { equivalenceClasses } from "./equivalence.ts";
import { specViews } from "./cross-venue-specs.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "./confirmations.ts";
import { known, unknown } from "./field.ts";
import type { ContractSpec, SpecConfirmation } from "./index-types.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";

const c = (field: SpecConfirmation["field"], value: unknown): SpecConfirmation => ({
  venue: "polymarket",
  field,
  marketKinds: "all",
  value,
  decision: "D-test",
  approvedOn: "2026-11-21",
});
const CONFIRMED = [
  c("edge.venueChange", "same rules"),
  c("edge.forfeit", "official result"),
  c("edge.scoreCorrection", "first reported result"),
  c("settlement.payoutPerContractUsd", 1),
];
const base = extractPolymarketSpec(input("moneyline", "Bills", { confirmations: CONFIRMED }));
const twin = (id: string, over: (s: ContractSpec) => ContractSpec = (s) => s): ContractSpec =>
  over({ ...base, identity: { ...base.identity, contractId: id } });

void describe("equivalenceClasses (Task 013)", () => {
  void it("identical payouts in every scenario form one class", () => {
    const r = equivalenceClasses([twin("a"), twin("b")]);
    assert.equal(r.classes.length, 1);
    assert.deepEqual(
      r.classes[0]?.members.map((m) => m.contractId),
      ["a", "b"],
    );
    assert.deepEqual(r.similar, []);
  });
  void it("a different tie rule is similar, not equivalent, with the rule named", () => {
    const r = equivalenceClasses([
      twin("a"),
      twin("b", (s) => ({
        ...s,
        edge: { ...s.edge, tie: known({ kind: "pays", yes: 0 }, "rules_text") },
      })),
    ]);
    assert.equal(r.classes.length, 2);
    assert.deepEqual(r.similar, [{ a: "a", b: "b", differences: ["tie"] }]);
  });
  void it("overtime excluded differs on the overtime-win scenario", () => {
    const r = equivalenceClasses([
      twin("a"),
      twin("b", (s) => ({
        ...s,
        event: { ...s.event, overtimeIncluded: known(false, "rules_text") },
      })),
    ]);
    assert.deepEqual(r.similar[0]?.differences, ["team wins in overtime"]);
  });
  void it("a different result source or forfeit rule is a difference too", () => {
    const r = equivalenceClasses([
      twin("a"),
      twin("b", (s) => ({
        ...s,
        event: { ...s.event, resultSource: known("https://example.com/scores", "venue_api") },
      })),
    ]);
    assert.deepEqual(r.similar[0]?.differences, ["event.resultSource"]);
  });
  void it("an unknown payout rule can never be shown equivalent: listed as unresolved", () => {
    const unconfirmed = extractPolymarketSpec(input("moneyline", "Bills"));
    const r = equivalenceClasses([
      twin("a"),
      { ...unconfirmed, identity: { ...unconfirmed.identity, contractId: "u" } },
    ]);
    assert.deepEqual(r.unresolved, [
      {
        contractId: "u",
        unknown: [
          "edge.venueChange",
          "edge.forfeit",
          "edge.scoreCorrection",
          "settlement.payoutPerContractUsd",
        ],
      },
    ]);
    assert.equal(r.classes.length, 1);
  });
  void it("the other team's contract is a different outcome, not a near-match", () => {
    const dolphins = extractPolymarketSpec(
      input("moneyline", "Dolphins", { confirmations: CONFIRMED }),
    );
    const r = equivalenceClasses([twin("a"), dolphins]);
    assert.deepEqual([r.classes.length, r.similar.length], [2, 0]);
  });
  const noOutcome = (value: unknown) => (s: ContractSpec) => ({
    ...s,
    settlement: { ...s.settlement, noOutcomeHandling: known(value as string, "venue_api") },
  });
  void it("AU-1: contracts that differ only in what happens when no outcome applies are not equivalent", () => {
    const r = equivalenceClasses([twin("a"), twin("b", noOutcome("refund at cost"))]);
    assert.equal(r.classes.length, 2);
    assert.deepEqual(r.similar, [
      { a: "a", b: "b", differences: ["settlement.noOutcomeHandling"] },
    ]);
    // the live view (specViews) no longer offers one as directly comparable with the other
    const rows = [twin("a"), twin("b", noOutcome("refund at cost"))].map((spec) => ({
      contractId: spec.identity.contractId,
      version: 1,
      validFrom: 0,
      rawHash: "",
      spec,
      complete: true,
      missing: [],
      diff: null,
      reviewStatus: "initial" as const,
    }));
    const v = specViews(rows, null, "REG");
    assert.equal(v["a"].equivalence.note, "similar, not equivalent: settlement.noOutcomeHandling");
    assert.notEqual(v["a"].equivalence.classId, v["b"].equivalence.classId);
  });
  void it("AU-1: an unknown or blank no-outcome rule never counts as equal, even with itself", () => {
    const not = (s: ContractSpec) => ({
      ...s,
      settlement: { ...s.settlement, noOutcomeHandling: unknown<string>("not published") },
    });
    for (const edit of [not, noOutcome(""), noOutcome("  "), noOutcome(null)]) {
      const r = equivalenceClasses([twin("a", edit), twin("b", edit)]);
      assert.deepEqual(r.classes, []);
      assert.deepEqual(r.unresolved, [
        { contractId: "a", unknown: ["settlement.noOutcomeHandling"] },
        { contractId: "b", unknown: ["settlement.noOutcomeHandling"] },
      ]);
    }
  });
  void it("a payout that is not a usable number is unresolved, not equal to itself", () => {
    const worth = (v: unknown) => (s: ContractSpec) => ({
      ...s,
      settlement: { ...s.settlement, payoutPerContractUsd: known(v as number, "owner_confirmed") },
    });
    const tie = (yes: unknown) => (s: ContractSpec) => ({
      ...s,
      edge: { ...s.edge, tie: known({ kind: "pays" as const, yes: yes as number }, "rules_text") },
    });
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, "1", null])
      for (const edit of [worth(bad), tie(bad)])
        assert.deepEqual(equivalenceClasses([twin("a", edit), twin("b", edit)]).classes, []);
  });
  void it("every spec read from the recorded fixture keeps its verdict: complete ones are classed as before", () => {
    const specs = ["Bills", "Dolphins"].map((t) =>
      extractPolymarketSpec(input("moneyline", t, { confirmations: OWNER_SPEC_CONFIRMATIONS })),
    );
    const r = equivalenceClasses(specs);
    assert.deepEqual([r.classes.length, r.similar, r.unresolved], [2, [], []]);
    for (const s of specs)
      assert.equal(s.settlement.noOutcomeHandling.value, "equal_split: each outcome pays half");
  });
});
