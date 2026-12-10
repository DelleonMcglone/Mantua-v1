/**
 * Task 119 — the status block under the matchup probability chart: what
 * is served, in the server's words, and never a "production" claim the
 * client cannot know to be true.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { matchupProbability } from "./adapter-probability.ts";
import { analysisResult } from "./fixtures.ts";

const SAID = "Mantua's model (v_adjustments) for NFL win probability.";
const status = (over: Record<string, unknown> = {}): string[] => {
  const [p] = matchupProbability(analysisResult(over), "Home", "Away");
  assert.ok(p);
  return p.status;
};

void describe("matchupProbability status", () => {
  void it("says which model is served, with the server's statement when it gave one", () => {
    const plain = status();
    assert.equal(plain[0], "Served for this game: v_adjustments, version 1.");
    assert.match(plain.at(-1) ?? "", /no ensemble or average of several models is served/);
    const said = status({
      production: { source: "model", model: "v_adjustments", version: "1", statement: SAID },
    });
    assert.equal(said[0], `Served for this game: v_adjustments, version 1. ${SAID}`);
  });

  void it("never says 'production' itself: a served model may still be under evaluation", () => {
    assert.doesNotMatch(status().join(" "), /production|shadow/i);
  });

  void it("gives the estimator's confidence only while a model is served", () => {
    const analysis = { probabilityBps: 6800, confidence: "medium" };
    assert.equal(status({ analysis })[1], "The model's own confidence in this estimate: medium.");
    const consensus = status({ analysis, production: { source: "market consensus", model: null } });
    assert.match(
      consensus[0] ?? "",
      /^No Mantua model is served for this game: .* market consensus/,
    );
    assert.doesNotMatch(consensus.join(" "), /confidence/);
  });
});
