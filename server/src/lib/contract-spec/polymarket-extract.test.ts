import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { completeness } from "./completeness.ts";
import { input } from "./extract-fake.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";

void describe("extractPolymarketSpec — moneyline (recorded Gamma market)", () => {
  const s = extractPolymarketSpec(input("moneyline", "Bills"));
  void it("event: definition and overtime from the rules text, result source from the API", () => {
    assert.deepEqual(
      [s.event.definition.status, s.event.definition.source],
      ["known", "rules_text"],
    );
    assert.match(String(s.event.definition.value), /Bills win the game/);
    assert.deepEqual(
      [s.event.overtimeIncluded.value, s.event.overtimeIncluded.source],
      [true, "rules_text"],
    );
    assert.deepEqual(
      [s.event.resultSource.value, s.event.resultSource.source],
      ["https://www.nfl.com/scores", "venue_api"],
    );
  });
  void it("edge rules: tie, postponement, cancellation, abandonment from the rules text", () => {
    assert.deepEqual(s.edge.tie.value, { kind: "pays", yes: 0.5 });
    assert.deepEqual(s.edge.postponement.value, {
      deadline: "Tuesday, November 24, 2026, 11:59 PM ET",
      ifNotPlayed: { kind: "pays", yes: 0.5 },
    });
    assert.deepEqual(s.edge.cancellation.value, { kind: "pays", yes: 0.5 });
    assert.deepEqual(s.edge.abandonment.value, {
      determinedResultStands: true,
      otherwise: { kind: "pays", yes: 0.5 },
    });
  });
  void it("silent rules stay unknown, never defaulted", () => {
    for (const f of [
      s.edge.venueChange,
      s.edge.forfeit,
      s.edge.scoreCorrection,
      s.settlement.payoutPerContractUsd,
    ]) {
      assert.equal(f.status, "unknown");
    }
  });
  void it("settlement and trading terms from the API", () => {
    assert.deepEqual(
      [s.settlement.challengeSeconds.value, s.settlement.challengeSeconds.source],
      [900, "venue_api"],
    );
    assert.equal(s.settlement.noOutcomeHandling.value, "equal_split: each outcome pays half");
    assert.equal(s.trading.tickSize.value, 0.01);
    assert.equal(s.trading.minOrderSize.value, 5);
    assert.equal(s.trading.maxOrderSize.status, "unknown");
    assert.match(String(s.trading.haltRules.value), /book cleared at game start/);
    assert.equal(s.trading.feeScheduleRef.value, "sports_fees_v3");
  });
  void it("not spec complete: the missing payout fields are listed", () => {
    assert.deepEqual(completeness(s), {
      complete: false,
      missing: [
        "edge.venueChange",
        "edge.forfeit",
        "edge.scoreCorrection",
        "settlement.payoutPerContractUsd",
      ],
      unrecognized: [],
    });
  });
  void it("provenance: the raw text verbatim, its hash, the API fields and the retrieval time", () => {
    assert.match(s.provenance.rawText, /^In the upcoming NFL football game/);
    assert.match(s.provenance.rawHash, /^[0-9a-f]{64}$/);
    assert.equal(s.provenance.apiFields["fallbackResolution"], "equal_split");
  });
});

void describe("extractPolymarketSpec — spreads, totals and the perspective of each token", () => {
  void it("spread: a tied game pays the side that does not need to cover", () => {
    assert.deepEqual(extractPolymarketSpec(input("spread", "Dolphins")).edge.tie.value, {
      kind: "pays",
      yes: 0,
    });
    assert.deepEqual(extractPolymarketSpec(input("spread", "Bills")).edge.tie.value, {
      kind: "pays",
      yes: 1,
    });
  });
  void it("total: a tied game is not a separate case; overtime is unknown and listed missing", () => {
    const s = extractPolymarketSpec(input("total", "Over"));
    assert.equal(s.edge.tie.value?.kind, "not_applicable");
    assert.ok(completeness(s).missing.includes("event.overtimeIncluded"));
  });
});
