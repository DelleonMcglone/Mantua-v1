import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./evaluate.ts";
import { inputs } from "./evaluate-fake.ts";

const base = inputs().book;
if (!base) throw new Error("fixture");
const BOOK = base;

const reason = (over: Parameters<typeof inputs>[0]) => {
  const r = evaluate(inputs(over));
  return r.evaluable ? null : r.reason;
};

void describe("evaluate — not evaluable, with the reason (Task 014)", () => {
  void it("no spec, or a spec that is not complete", () => {
    assert.equal(reason({ spec: null }), "no contract spec in force at as_of");
    const base = inputs();
    assert.equal(
      reason({ spec: base.spec && { ...base.spec, complete: false, missing: ["edge.forfeit"] } }),
      "spec incomplete: edge.forfeit",
    );
  });
  void it("a stale book, no book, or a market that is not open", () => {
    assert.equal(
      reason({ book: { ...BOOK, stale: true, staleReasons: ["feed_not_confirmed"] } }),
      "stale order book: feed_not_confirmed",
    );
    assert.equal(reason({ book: null }), "no order book at as_of");
    assert.equal(reason({ status: "paused" }), "market paused");
  });
  void it("no probability (no consensus before kickoff)", () => {
    assert.equal(reason({ probability: null }), "no consensus or approved signal at as_of");
  });
  void it("nothing on the ask side: evaluable, but no fill and no EV", () => {
    const r = evaluate(inputs({ book: { ...BOOK, asks: [] } }));
    assert.equal(r.evaluable ? null : r.reason, "no asks: nothing to buy at as_of");
  });
});
