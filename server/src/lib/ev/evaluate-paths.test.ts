import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { OWNER_SPEC_CONFIRMATIONS } from "../contract-spec/confirmations.ts";
import { input } from "../contract-spec/extract-fake.ts";
import { known } from "../contract-spec/field.ts";
import { extractPolymarketSpec } from "../contract-spec/polymarket-extract.ts";
import { evaluate } from "./evaluate.ts";
import { AS_OF, inputs, samplesBetween } from "./evaluate-fake.ts";

const signal = (evidence: boolean) => ({
  source: "signal" as const,
  signal: "synthesis",
  version: "v9",
  pHome: 0.7,
  samples: samplesBetween(0.66, 0.74),
  evidence,
  asOf: AS_OF - 1,
});

void describe("evaluate — approved signal path (Task 014)", () => {
  void it("an interval wholly above zero with evidence is positive; without evidence, inconclusive", () => {
    const pos = evaluate(inputs({ probability: signal(true) }));
    const inc = evaluate(inputs({ probability: signal(false) }));
    assert.ok(pos.evaluable && inc.evaluable);
    assert.deepEqual([pos.label, inc.label], ["positive", "inconclusive"]);
    assert.ok(pos.ev.interval.low > 0);
    assert.equal(pos.sources.probability, "synthesis@v9");
  });
});

void describe("evaluate — NO side, void, costs", () => {
  void it("NO is the other outcome token, at its own price and payout: 0.4003 − 0.58 = −0.1797", () => {
    const dolphins = extractPolymarketSpec(
      input("moneyline", "Dolphins", { confirmations: OWNER_SPEC_CONFIRMATIONS }),
    );
    const base = inputs();
    const r = evaluate(
      inputs({
        side: "no",
        size: 1,
        spec: base.spec && { ...base.spec, spec: dolphins },
        book: base.book && { ...base.book, asks: [["0.58", "10"]] },
      }),
    );
    assert.ok(r.evaluable);
    assert.deepEqual(
      [r.payout.probability, r.ev.perContract, r.label],
      [0.4003, -0.1797, "no approved signal"],
    );
  });
  void it("a tie that voids: P(void) reported, EV with the refund at cost", () => {
    const base = inputs();
    const s = base.spec;
    assert.ok(s);
    const voiding = {
      ...s,
      spec: {
        ...s.spec,
        edge: {
          ...s.spec.edge,
          tie: known({ kind: "void" as const, refund: "cost" as const }, "rules_text"),
        },
      },
    };
    const r = evaluate(inputs({ spec: voiding }));
    assert.ok(r.evaluable);
    assert.equal(r.payout.pVoid, 0.0034);
    assert.ok(r.ev.perContract > 0.16 && r.ev.perContract < 0.17);
  });
  void it("the cost hook: net EV, and the before-costs exclusion is lifted", () => {
    const r = evaluate(
      inputs({
        costs: {
          id: "flat-1c",
          estimate: (x) => ({
            totalUsd: x.fills.reduce((a, f) => a + f.contracts, 0) * 0.01,
            items: [],
          }),
        },
      }),
    );
    assert.ok(r.evaluable);
    assert.deepEqual([r.netEv?.total, r.costs?.model, r.excludes], [0.7885, "flat-1c", []]);
  });
});
