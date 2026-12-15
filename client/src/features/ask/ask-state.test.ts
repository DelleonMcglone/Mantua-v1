import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASK_CLOSED,
  closeAsk,
  openAsk,
  parseAsk,
  serializeAsk,
  toggleMaximized,
  withoutAgent,
} from "./ask-state.ts";

test("opening mounts the conversation once and keeps it when minimized", () => {
  const opened = openAsk(ASK_CLOSED);
  assert.deepEqual(opened, { open: true, maximized: false, view: "analyze", used: ["analyze"] });
  const again = openAsk(closeAsk(opened));
  assert.deepEqual(again.used, ["analyze"]);
  assert.equal(again.open, true);
});

test("minimizing leaves the maximized size behind but keeps the view", () => {
  const big = toggleMaximized(openAsk(ASK_CLOSED, "agent"));
  assert.equal(big.maximized, true);
  const closed = closeAsk(big);
  assert.deepEqual(closed, { open: false, maximized: false, view: "agent", used: ["agent"] });
  assert.equal(openAsk(closed).view, "agent");
});

test("both conversations stay mounted after switching between them", () => {
  const both = openAsk(openAsk(ASK_CLOSED, "analyze"), "agent");
  assert.deepEqual(both.used, ["analyze", "agent"]);
  assert.equal(both.view, "agent");
});

test("signing out drops the agent conversation and keeps research", () => {
  const both = openAsk(openAsk(ASK_CLOSED, "analyze"), "agent");
  assert.deepEqual(withoutAgent(both), {
    open: true,
    maximized: false,
    view: "analyze",
    used: ["analyze"],
  });
  // Open on the agent only: research takes its place.
  assert.deepEqual(withoutAgent(openAsk(ASK_CLOSED, "agent")).used, ["analyze"]);
  // Closed on the agent: nothing is mounted until it is opened again.
  assert.deepEqual(withoutAgent(closeAsk(openAsk(ASK_CLOSED, "agent"))).used, []);
  const research = openAsk(ASK_CLOSED);
  assert.equal(withoutAgent(research), research);
});

test("a reload restores whether the panel was open, and on what", () => {
  const state = openAsk(ASK_CLOSED, "agent");
  assert.deepEqual(parseAsk(serializeAsk(state)), {
    open: true,
    maximized: false,
    view: "agent",
    used: ["agent"],
  });
  assert.deepEqual(parseAsk(serializeAsk(closeAsk(state))).used, []);
  assert.deepEqual(parseAsk(null), ASK_CLOSED);
  assert.deepEqual(parseAsk("not json"), ASK_CLOSED);
  assert.equal(parseAsk('{"open":true,"view":"nonsense"}').view, "analyze");
});
