import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ChatTurn, Turn } from "./analyze-turns.ts";
import {
  loadThread,
  questionAwaitingLogin,
  saveThread,
  THREAD_STORAGE_KEY,
  withoutLastExchange,
  type ThreadStorage,
} from "./thread-store.ts";

function memory(limit = Infinity): ThreadStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw new Error("quota");
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

const reply = (over: Partial<ChatTurn> = {}): ChatTurn => ({
  id: "t2",
  role: "chat",
  question: "Who wins?",
  text: "The Bears.",
  parts: [],
  steps: [{ id: "s1", tool: "get_game", status: "ok", data: { big: "x".repeat(200) } }],
  streaming: false,
  ...over,
});
const thread = (over: Partial<ChatTurn> = {}): Turn[] => [
  { id: "t1", role: "user", text: "Who wins?" },
  reply(over),
];

void describe("the analyst thread survives a sign-in", () => {
  void it("comes back exactly as it was stored", () => {
    const s = memory();
    saveThread(s, null, thread());
    assert.deepEqual(loadThread(s, null), thread());
  });
  void it("is cleared by an empty thread, and unreadable data is no thread", () => {
    const s = memory();
    saveThread(s, null, thread());
    saveThread(s, null, []);
    assert.equal(s.map.has(THREAD_STORAGE_KEY), false);
    s.map.set(THREAD_STORAGE_KEY, "{not json");
    assert.deepEqual(loadThread(s, null), []);
    s.map.set(THREAD_STORAGE_KEY, JSON.stringify({ owner: null, turns: [{ role: "chat" }] }));
    assert.deepEqual(loadThread(s, null), []);
  });
  void it("marks a reply that was still arriving as interrupted", () => {
    const s = memory();
    saveThread(s, null, thread({ streaming: true }));
    const last = loadThread(s, null).at(-1);
    assert.ok(last?.role === "chat");
    assert.equal(last.streaming, false);
    assert.match(last.failed ?? "", /interrupted/);
  });
  void it("stores the text without the read data when the whole thread does not fit", () => {
    const s = memory(300);
    saveThread(s, null, thread());
    const last = loadThread(s, null).at(-1);
    assert.ok(last?.role === "chat");
    assert.equal(last.text, "The Bears.");
    assert.equal(last.steps[0]?.data, undefined);
  });
  void it("keeps a card's flag, and marks one whose figures did not fit", () => {
    const step = { id: "s1", tool: "get_game", status: "ok", display: "card" } as const;
    const carded = thread({ steps: [{ ...step, data: { big: "x".repeat(200) } }] });
    const whole = memory();
    saveThread(whole, null, carded);
    assert.deepEqual(loadThread(whole, null), carded);
    const small = memory(320);
    saveThread(small, null, carded);
    const last = loadThread(small, null).at(-1);
    assert.ok(last?.role === "chat");
    assert.deepEqual(last.steps, [{ ...step, dropped: true }]);
  });
  void it("names the question that was refused for want of a sign-in, and removes it for a retry", () => {
    assert.equal(questionAwaitingLogin(thread()), null);
    const refused = [
      ...thread(),
      ...thread({ id: "t4", question: "And next week?", needsLogin: true }),
    ];
    refused[2] = { id: "t3", role: "user", text: "And next week?" };
    assert.equal(questionAwaitingLogin(refused), "And next week?");
    assert.deepEqual(withoutLastExchange(refused), thread());
  });
  void it("goes with a visitor into their account, and from there to nobody else", () => {
    const s = memory();
    saveThread(s, null, thread());
    assert.deepEqual(loadThread(s, "alice"), thread());
    saveThread(s, "alice", thread());
    assert.deepEqual(loadThread(s, "alice"), thread());
    assert.deepEqual(loadThread(s, "bob"), []);
    assert.deepEqual(loadThread(s, null), []);
  });
  void it("does not show a thread stored before threads named their owner", () => {
    const s = memory();
    s.map.set(THREAD_STORAGE_KEY, JSON.stringify(thread()));
    assert.deepEqual(loadThread(s, "alice"), []);
  });
});
