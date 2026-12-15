import { test } from "node:test";
import assert from "node:assert/strict";
import { createUsage, type UsageName } from "./usage-core.ts";

function setup(stored = new Map<string, string>()) {
  const sent: [UsageName, number?][] = [];
  const usage = createUsage({
    send: (name, elapsedMs) => {
      sent.push(elapsedMs === undefined ? [name] : [name, elapsedMs]);
    },
    sinceLoad: () => 4200,
    storage: {
      getItem: (k) => stored.get(k) ?? null,
      setItem: (k, v) => void stored.set(k, v),
    },
  });
  return { usage, sent, stored };
}

test("the first opening after a page load carries the time since load, once", () => {
  const { usage, sent } = setup();
  usage.opened("launcher");
  usage.opened("launcher");
  assert.deepEqual(sent, [["ask_first_open", 4200], ["ask_open_launcher"], ["ask_open_launcher"]]);
});

test("each way in has its own event; a command or link has none", () => {
  const { usage, sent } = setup();
  usage.opened("other");
  usage.opened("research_cta");
  usage.opened("agent_card");
  assert.deepEqual(
    sent.map(([name]) => name),
    ["ask_first_open", "ask_open_research_cta", "ask_open_agent_card"],
  );
});

test("opening again after a message is a return, across a reload of the tab", () => {
  const first = setup();
  first.usage.opened("launcher");
  first.usage.message("agent");
  first.usage.opened("launcher");
  assert.equal(first.sent.at(-1)?.[0], "ask_return");
  // The same tab after a reload: its storage survives.
  const second = setup(first.stored);
  second.usage.opened("launcher");
  assert.deepEqual(
    second.sent.map(([name]) => name),
    ["ask_first_open", "ask_open_launcher", "ask_return"],
  );
});

test("a trade after a research question is counted as one; after only the agent it is not", () => {
  const agentOnly = setup();
  agentOnly.usage.message("agent");
  agentOnly.usage.tradeSubmitted();
  assert.deepEqual(
    agentOnly.sent.map(([name]) => name),
    ["ask_message_agent", "trade_submitted"],
  );
  const researched = setup();
  researched.usage.message("analyze");
  researched.usage.tradeSubmitted();
  assert.deepEqual(
    researched.sent.map(([name]) => name),
    ["ask_message_research", "trade_submitted", "trade_after_research"],
  );
});

test("with no storage nothing breaks and the flagged events are not sent", () => {
  const sent: UsageName[] = [];
  const usage = createUsage({
    send: (name) => void sent.push(name),
    sinceLoad: () => 1,
    storage: null,
  });
  usage.message("analyze");
  usage.opened("launcher");
  usage.tradeSubmitted();
  usage.contextUsed();
  usage.agentCreate();
  usage.agentManage();
  assert.deepEqual(sent, [
    "ask_message_research",
    "ask_first_open",
    "ask_open_launcher",
    "trade_submitted",
    "ask_context_used",
    "agent_create",
    "agent_manage",
  ]);
});
