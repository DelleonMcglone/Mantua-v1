import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { completeness } from "./completeness.ts";
import { OWNER_SPEC_CONFIRMATIONS } from "./confirmations.ts";
import { input } from "./extract-fake.ts";
import { outcomeProbs, payoutProbability } from "./payout.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { summarize } from "./summary.ts";

const spec = (kind: string, label: string) =>
  extractPolymarketSpec(input(kind, label, { confirmations: OWNER_SPEC_CONFIRMATIONS }));

void describe("D-166 owner confirmations (Task 013)", () => {
  void it("moneyline, spread and total contracts are spec complete under them", () => {
    for (const [kind, label] of [
      ["moneyline", "Bills"],
      ["spread", "Dolphins"],
      ["total", "Over"],
    ] as const) {
      assert.deepEqual(completeness(spec(kind, label)), {
        complete: true,
        missing: [],
        unrecognized: [],
      });
    }
  });
  void it("each confirmed field says it is the owner's, with the decision", () => {
    const s = spec("total", "Over");
    assert.deepEqual(
      [
        s.event.overtimeIncluded.value,
        s.event.overtimeIncluded.source,
        s.event.overtimeIncluded.note,
      ],
      [true, "owner_confirmed", "D-166 (2026-11-21)"],
    );
    assert.equal(spec("moneyline", "Bills").event.overtimeIncluded.source, "rules_text");
  });
  void it("the summary and the consensus payout follow from them", () => {
    assert.ok(
      summarize(spec("moneyline", "Bills")).lines.includes(
        "Expected settlement: within 24 hours of kickoff.",
      ),
    );
    const p = payoutProbability(spec("moneyline", "Bills"), outcomeProbs(0.6, "REG"));
    assert.ok(p.supported);
    assert.equal(p.expectedPayout, 0.5997);
  });
});
