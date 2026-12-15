import { test } from "node:test";
import assert from "node:assert/strict";
import { askReady, dropWaiting, sendToAsk } from "./ask-bus.ts";

test("a message waits for its conversation, then arrives once, in order", () => {
  const got: string[] = [];
  sendToAsk("analyze", "first");
  sendToAsk("analyze", "second", true);
  const off = askReady("analyze", (text, spoken) => got.push(`${text}:${String(spoken)}`));
  assert.deepEqual(got, ["first:false", "second:true"]);
  sendToAsk("analyze", "third");
  assert.deepEqual(got, ["first:false", "second:true", "third:false"]);
  off();
  sendToAsk("analyze", "fourth");
  assert.equal(got.length, 3);
  dropWaiting("analyze");
});

test("what waited for a conversation that never opened can be dropped", () => {
  const got: string[] = [];
  sendToAsk("agent", "buy the Chiefs");
  dropWaiting("agent");
  const off = askReady("agent", (text) => got.push(text));
  assert.deepEqual(got, []);
  off();
});

test("each conversation hears only its own messages", () => {
  const research: string[] = [];
  const agent: string[] = [];
  const offA = askReady("analyze", (t) => research.push(t));
  const offB = askReady("agent", (t) => agent.push(t));
  sendToAsk("agent", "a");
  sendToAsk("analyze", "b");
  assert.deepEqual(research, ["b"]);
  assert.deepEqual(agent, ["a"]);
  offA();
  offB();
});
