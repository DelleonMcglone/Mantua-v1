import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChatTurn, Turn } from "./analyze-turns.ts";
import { guestNotice } from "./guest-notice.ts";

const thread = (over: Partial<ChatTurn> = {}): Turn[] => [
  { id: "1", role: "user", text: "q" },
  {
    id: "2",
    role: "chat",
    question: "q",
    text: "a",
    parts: [],
    steps: [],
    streaming: false,
    ...over,
  },
];

void describe("what a signed-out visitor is told", () => {
  void it("says each message at its moment", () => {
    assert.deepEqual(guestNotice([], 3), {
      text: "Research matchups, analyze market odds and ask up to 3 questions without creating an account.",
      signIn: false,
    });
    assert.deepEqual(guestNotice(thread(), 2), {
      text: "You have 2 guest questions remaining.",
      signIn: false,
    });
    assert.deepEqual(guestNotice(thread(), 1), {
      text: "You have 1 guest question remaining.",
      signIn: false,
    });
    const signIn = {
      text: "Sign in to continue your conversation, access personalized insights and manage your portfolio.",
      signIn: true,
    };
    assert.deepEqual(guestNotice(thread(), 0), signIn);
    assert.deepEqual(guestNotice([], 0), signIn, "a new chat does not restart the count");
  });
  void it("waits for the reply, and says nothing it does not know", () => {
    assert.equal(guestNotice(thread({ streaming: true }), 0), null);
    assert.equal(guestNotice([], null), null);
    assert.equal(guestNotice(thread({ failed: "outage" }), 3), null);
  });
  void it("gives the server's reason when it refused, even with questions left", () => {
    const refused = thread({ needsLogin: true, failed: "Your network's are used up." });
    assert.deepEqual(guestNotice(refused, 2), {
      text: "Your network's are used up.",
      signIn: true,
    });
  });
});
