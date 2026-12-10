/**
 * Task 120 — when a reply offers follow-up prompts, and which questions
 * count as already asked.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { offersPrompts, questionsAsked, type ChatTurn, type Turn } from "./analyze-turns.ts";

const reply = (over: Partial<ChatTurn> = {}): ChatTurn => ({
  id: "t2",
  role: "chat",
  question: "q",
  text: "a",
  parts: [],
  steps: [],
  streaming: false,
  ...over,
});

void describe("offersPrompts", () => {
  void it("offers prompts on the latest finished reply only", () => {
    assert.equal(offersPrompts(reply(), true), true);
    assert.equal(offersPrompts(reply(), false), false);
  });

  void it("offers none while the reply streams or after it fails", () => {
    assert.equal(offersPrompts(reply({ streaming: true }), true), false);
    assert.equal(offersPrompts(reply({ failed: "stopped" }), true), false);
    assert.equal(offersPrompts(reply({ streaming: true, failed: "stopped" }), true), false);
  });
});

void describe("questionsAsked", () => {
  void it("lists the reader's questions, oldest first, and no replies", () => {
    const thread: Turn[] = [
      { id: "t1", role: "user", text: "first" },
      reply({ text: "not a question" }),
      { id: "t3", role: "user", text: "second" },
    ];
    assert.deepEqual(questionsAsked(thread), ["first", "second"]);
    assert.deepEqual(questionsAsked([]), []);
  });
});
