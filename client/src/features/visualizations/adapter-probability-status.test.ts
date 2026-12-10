/**
 * Tasks 119 and 122 — the status block under the matchup probability
 * chart: never a "production" claim the client cannot know to be true, and
 * never the served model's internal name or version (Task 122).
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
  void it("keeps a served model's name, version and provenance statement out of the reader's view", () => {
    const plain = status();
    assert.deepEqual(plain, [
      "One number per source: no ensemble or average of several models is served.",
    ]);
    const said = status({
      production: {
        source: "model",
        model: "v_adjustments",
        version: "task-004+0f45c5191a20",
        statement: SAID,
      },
    });
    assert.deepEqual(said, plain);
    assert.doesNotMatch(said.join(" "), /Served for this game|version|v_adjustments|task-004/);
  });

  void it("never says 'production' itself: a served model may still be under evaluation", () => {
    assert.doesNotMatch(status().join(" "), /production|shadow/i);
  });

  void it("gives the estimator's confidence only while a model is served", () => {
    const analysis = { probabilityBps: 6800, confidence: "medium" };
    assert.equal(status({ analysis })[0], "The model's own confidence in this estimate: medium.");
    const consensus = status({ analysis, production: { source: "market consensus", model: null } });
    assert.match(
      consensus[0] ?? "",
      /^No Mantua model is served for this game: .* market consensus/,
    );
    assert.doesNotMatch(consensus.join(" "), /confidence/);
  });
});
