import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { detectIntent } from "./chat-intent.ts";
import { answersWhileBrowsing, continuesAnalystThread } from "./command-route.ts";

void describe("continuesAnalystThread", () => {
  void it("appends a follow-up question to an open analyst thread", () => {
    // The two questions from the walkthrough: free text, then an analyze intent.
    assert.equal(
      continuesAnalystThread("analyze", detectIntent("what was the score last night?")),
      true,
    );
    assert.equal(continuesAnalystThread("analyze", detectIntent("who was favored to win?")), true);
  });
  void it("does not hijack a command that belongs to another surface", () => {
    assert.equal(continuesAnalystThread("analyze", { kind: "agent" }), false);
    assert.equal(continuesAnalystThread("analyze", { kind: "home" }), false);
  });
  void it("only applies while the analyst is the open route", () => {
    assert.equal(continuesAnalystThread("home", null), false);
    assert.equal(continuesAnalystThread("market", { kind: "analyze" }), false);
  });
});

void describe("answersWhileBrowsing", () => {
  const answered = (text: string) => answersWhileBrowsing(text, detectIntent(text));
  void it("answers a schedule question that also names a page", () => {
    for (const text of [
      "Which NFL games are next?",
      "which nfl games are next",
      "What NBA games are on tonight?",
      "When are the next Premier League games?",
      "Are there any NHL games today?",
      "NFL games this weekend?",
      "What can I trade right now?",
    ]) {
      assert.equal(answered(text), true, text);
    }
  });
  void it("leaves an order to open the page alone", () => {
    for (const text of ["nfl", "NFL markets", "show nfl games", "Show me today's NFL markets"]) {
      assert.equal(answered(text), false, text);
    }
  });
  void it("never touches a trade, the portfolio, the agent or plain research", () => {
    for (const text of [
      "Can you open a position on the Chiefs?",
      "What's in my portfolio?",
      "What is my agent wallet balance?",
      "Who wins the Bears game?",
    ]) {
      assert.equal(answered(text), false, text);
    }
  });
});
