import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { completeness } from "./completeness.ts";
import { input } from "./extract-fake.ts";
import type { SpecConfirmation } from "./confirmations.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";

void describe("extractPolymarketSpec — rules text in an unexpected format", () => {
  void it("a tie sentence that resolves to one team is not read: tie unknown, sentence kept", () => {
    const i = input("moneyline", "Bills");
    const raw = i.contract.rawWording.replace(
      "If the game ends in a tie, this market will resolve 50-50.",
      'If the game ends in a tie, this market will resolve to "Bills".',
    );
    const s = extractPolymarketSpec({ ...i, contract: { ...i.contract, rawWording: raw } });
    assert.equal(s.edge.tie.status, "unknown");
    assert.deepEqual(completeness(s).unrecognized, [
      'If the game ends in a tie, this market will resolve to "Bills".',
    ]);
    assert.equal(completeness(s).complete, false);
  });
  void it("a missing API field is unknown, not defaulted", () => {
    const i = input("moneyline", "Bills");
    const s = extractPolymarketSpec({
      ...i,
      contract: { ...i.contract, apiRules: { ...i.contract.apiRules, resolutionSource: null } },
    });
    assert.equal(s.event.resultSource.status, "unknown");
  });
});

void describe("extractPolymarketSpec — clarifications and owner confirmations", () => {
  void it("a clarification is part of the raw text and changes the hash", () => {
    const a = extractPolymarketSpec(input("moneyline", "Bills"));
    const b = extractPolymarketSpec(
      input("moneyline", "Bills", {
        clarifications: [
          { content: "Rules updated for clarity.", postedAt: Date.parse("2026-11-21T20:00:00Z") },
        ],
      }),
    );
    assert.notEqual(a.provenance.rawHash, b.provenance.rawHash);
    assert.match(
      b.provenance.rawText,
      /Clarification \(posted 2026-11-21T20:00:00.000Z\): Rules updated for clarity\./,
    );
  });
  void it("owner confirmations fill silent fields, marked confirmed, and complete the spec", () => {
    const c = (field: SpecConfirmation["field"], value: unknown): SpecConfirmation => ({
      venue: "polymarket",
      field,
      marketKinds: "all",
      value,
      decision: "D-test",
      approvedOn: "2026-11-21",
    });
    const s = extractPolymarketSpec(
      input("moneyline", "Bills", {
        confirmations: [
          c("edge.venueChange", "game played elsewhere: same rules"),
          c("edge.forfeit", "venue resolution per official result"),
          c("edge.scoreCorrection", "result as first reported"),
          c("settlement.payoutPerContractUsd", 1),
        ],
      }),
    );
    assert.deepEqual(
      [s.settlement.payoutPerContractUsd.value, s.settlement.payoutPerContractUsd.source],
      [1, "owner_confirmed"],
    );
    assert.deepEqual(completeness(s), { complete: true, missing: [], unrecognized: [] });
  });
});
