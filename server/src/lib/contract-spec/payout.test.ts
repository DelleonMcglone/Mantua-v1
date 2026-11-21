import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input } from "./extract-fake.ts";
import { known } from "./field.ts";
import type { ContractSpec, Payout } from "./model.ts";
import { outcomeProbs, payoutProbability, TIE_RATE } from "./payout.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";

const bills = extractPolymarketSpec(input("moneyline", "Bills")); // home team BUF, tie 50-50
const withTie = (s: ContractSpec, p: Payout): ContractSpec => ({
  ...s,
  edge: { ...s.edge, tie: known(p, "rules_text") },
});
const probs = { homeWin: 0.6, awayWin: 0.38, tie: 0.02, tieSource: "forecaster" as const };

void describe("payoutProbability — winner contracts, each edge rule (Task 013)", () => {
  void it("tie resolves 50-50: E = P(win) + 0.5·P(tie)", () => {
    const r = payoutProbability(bills, probs);
    assert.ok(r.supported);
    {
      assert.equal(r.expectedPayout, 0.61);
      assert.deepEqual([r.pFull, r.pHalf, r.pZero, r.pVoid], [0.6, 0.02, 0.38, 0]);
    }
  });
  void it("tie resolves NO: E = P(win), not P(win | no tie)", () => {
    const r = payoutProbability(withTie(bills, { kind: "pays", yes: 0 }), probs);
    assert.equal(r.supported && r.expectedPayout, 0.6);
  });
  void it("tie voids: E is conditional on no void, and the void probability is reported", () => {
    const r = payoutProbability(withTie(bills, { kind: "void", refund: "cost" }), probs);
    assert.equal(r.supported && r.expectedPayout, 0.6122);
    assert.equal(r.supported && r.pVoid, 0.02);
  });
  void it("overtime excluded: regulation probabilities, historical regulation-tie rate stated", () => {
    const s = { ...bills, event: { ...bills.event, overtimeIncluded: known(false, "rules_text") } };
    const r = payoutProbability(s, probs);
    assert.ok(r.supported);
    assert.ok(r.expectedPayout < 0.61);
    assert.ok(r.assumptions.some((a) => /tied after regulation/.test(a)));
  });
  void it("the no-result payout is reported; its probability is stated as not estimated", () => {
    const r = payoutProbability(bills, probs);
    assert.ok(r.supported);
    assert.deepEqual(r.noResult.payout, { kind: "pays", yes: 0.5 });
    assert.equal(r.noResult.probability, null);
  });
});

void describe("payoutProbability — refusals and inputs", () => {
  void it("spread and total contracts need a margin or total distribution no forecaster gives", () => {
    const r = payoutProbability(extractPolymarketSpec(input("spread", "Bills")), probs);
    assert.deepEqual(
      [r.supported, r.supported ? null : r.reason],
      [false, "no forecaster provides a margin or total-points distribution"],
    );
  });
  void it("an unknown tie or overtime rule is refused, never assumed", () => {
    const s = {
      ...bills,
      edge: {
        ...bills.edge,
        tie: { status: "unknown" as const, value: null, source: null, note: "x" },
      },
    };
    const r = payoutProbability(s, probs);
    assert.deepEqual(
      [r.supported, r.supported ? null : r.reason],
      [false, "unknown payout rule: edge.tie"],
    );
  });
  void it("a two-way probability gets the documented regular-season tie rate, and says so", () => {
    const p = outcomeProbs(0.6, "REG");
    assert.equal(p.tieSource, "historical");
    assert.equal(p.tie, TIE_RATE.regularSeason.rate);
    assert.equal(Math.round((p.homeWin + p.awayWin + p.tie) * 1e9) / 1e9, 1);
    assert.equal(outcomeProbs(0.6, "POST").tie, 0);
  });
});
