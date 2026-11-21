import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input } from "./extract-fake.ts";
import { equivalenceClasses } from "./equivalence.ts";
import { known } from "./field.ts";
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
});
