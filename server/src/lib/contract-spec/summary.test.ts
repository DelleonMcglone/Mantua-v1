import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input } from "./extract-fake.ts";
import { known } from "./field.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { summarize } from "./summary.ts";

const bills = extractPolymarketSpec(input("moneyline", "Bills"));
const over = extractPolymarketSpec(input("total", "Over"));

void describe("summarize (Task 013 plain-language summary, from the spec only)", () => {
  void it("non-standard rules come first: the half-pay tie and the half-pay no-result", () => {
    const s = summarize(bills);
    assert.deepEqual(s.nonStandard.slice(0, 2), [
      "If the game ends tied, YES pays half.",
      "If the game has not started by Tuesday, November 24, 2026, 11:59 PM ET, YES pays half.",
    ]);
    assert.ok(s.lines.indexOf(s.nonStandard[0] ?? "") < s.lines.indexOf("Overtime counts."));
  });
  void it("unknown fields are shown as unknown, never left out", () => {
    const s = summarize(bills);
    assert.ok(s.lines.includes("If the game moves to another venue: unknown."));
    assert.ok(s.lines.includes("Forfeit: unknown."));
    assert.ok(s.lines.includes("Pays per contract: unknown."));
  });
  void it("a total silent on overtime says so, as non-standard", () => {
    assert.ok(summarize(over).nonStandard.includes("Overtime: unknown."));
  });
  void it("faithful to the spec: change a field and the summary changes with it", () => {
    const confirmed = {
      ...bills,
      settlement: { ...bills.settlement, payoutPerContractUsd: known(1, "owner_confirmed") },
    };
    assert.ok(summarize(confirmed).lines.includes("Pays per contract: $1."));
    const noTie = {
      ...bills,
      edge: { ...bills.edge, tie: known({ kind: "pays" as const, yes: 0 }, "rules_text") },
    };
    assert.ok(summarize(noTie).lines.includes("If the game ends tied, YES pays nothing."));
    assert.ok(!summarize(noTie).nonStandard.includes("If the game ends tied, YES pays half."));
  });
  void it("settlement timing from the spec: the challenge window in minutes", () => {
    assert.ok(
      summarize(bills).lines.includes(
        "Settled by the venue's oracle; a proposed result can be challenged for 15 minutes.",
      ),
    );
  });
});
