/**
 * Task 120 — which charts a question is about: a fixed word list, never
 * the model, and nothing preferred when the question names no subject.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { preferredKinds } from "./prompt-intent.ts";

const kinds = (q: string) => [...preferredKinds(q)].sort();

void describe("preferredKinds", () => {
  void it("reads the subject of a question from its words", () => {
    assert.deepEqual(kinds("How has the line moved on the Eagles?"), ["probability_history"]);
    assert.deepEqual(kinds("what's the score in the Seahawks game"), ["live_game"]);
    assert.deepEqual(kinds("Compare Polymarket and Kalshi for the Chiefs"), ["venue_comparison"]);
    assert.deepEqual(kinds("biggest gaps on today's slate"), ["divergence"]);
    assert.deepEqual(kinds("what is the expected value at 62 cents?"), ["ev_simulator"]);
    assert.deepEqual(kinds("how is my portfolio doing"), ["portfolio_exposure"]);
    assert.deepEqual(kinds("How accurate is Mantua?"), ["calibration"]);
    assert.deepEqual(kinds("Eagles vs Cowboys team stats"), ["team_comparison"]);
    assert.deepEqual(kinds("what are the chances the Eagles win"), ["matchup_probability"]);
  });

  void it("can prefer more than one kind", () => {
    assert.deepEqual(kinds("who wins, and how has the price moved over time?"), [
      "matchup_probability",
      "probability_history",
    ]);
  });

  void it("matches whole words, whatever the case or punctuation", () => {
    assert.deepEqual(kinds("LIVE SCORE: Q3?"), ["live_game"]);
    // "ev" is a word in "the EV", not a part of "every", "never" or "event".
    assert.deepEqual(kinds("what's the EV here"), ["ev_simulator"]);
    assert.deepEqual(kinds("every event I never asked about"), []);
    // "record" alone is a team's record, not Mantua's track record.
    assert.deepEqual(kinds("what is the Eagles' record"), ["team_comparison"]);
    assert.deepEqual(kinds("Mantua's track record"), ["calibration"]);
    assert.deepEqual(kinds("how good is your track record?"), ["calibration"]);
    assert.deepEqual(kinds("the Eagles' track record this season"), ["team_comparison"]);
  });

  void it("does not take an everyday word for a subject", () => {
    for (const q of [
      "which model do you use",
      "predict the final score",
      "do the Eagles live up to the hype",
      "analyze today's slate",
      "what changed for the Chiefs",
      "is a win likely",
    ]) {
      assert.deepEqual(kinds(q), [], q);
    }
  });

  void it("prefers nothing for a question with no subject it knows, or no question", () => {
    assert.deepEqual(kinds("analyze the Eagles and Cowboys"), []);
    assert.deepEqual(kinds(""), []);
    assert.deepEqual(kinds("   "), []);
    assert.deepEqual([...preferredKinds(undefined)], []);
  });

  void it("reads only the start of a very long question, and ignores odd characters", () => {
    assert.deepEqual(kinds(`${"x ".repeat(50_000)} halftime`), []);
    assert.deepEqual(kinds("halftime\u0000\u202e"), ["live_game"]);
  });
});
