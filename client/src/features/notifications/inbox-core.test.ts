import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  badgeText,
  labelOf,
  matchesFilter,
  newArrivals,
  timeAgo,
  type InboxItem,
} from "./inbox-core.ts";

const item = (over: Partial<InboxItem> = {}): InboxItem => ({
  id: "n1",
  topic: "trades",
  mode: "live",
  tone: "success",
  title: "Trade executed",
  body: "You bought Bears YES.",
  url: "/?open=profile",
  createdAt: "2026-12-13T12:00:00.000Z",
  read: false,
  ...over,
});

void describe("notification bell rules", () => {
  void it("files settlements under Trades and agent actions under Agents", () => {
    assert.equal(matchesFilter(item({ topic: "settlement" }), "trades"), true);
    assert.equal(matchesFilter(item({ topic: "agent" }), "trades"), false);
    assert.equal(matchesFilter(item({ topic: "agent" }), "agent"), true);
    assert.equal(matchesFilter(item({ topic: "positions" }), "all"), true);
    assert.equal(matchesFilter(item({ topic: "positions" }), "agent"), false);
  });
  void it("labels paper activity as paper", () => {
    assert.equal(labelOf(item()), "Trade");
    assert.equal(labelOf(item({ mode: "paper" })), "Paper trade");
    assert.equal(labelOf(item({ topic: "positions" })), "Risk management");
    assert.equal(labelOf(item({ topic: "agent", mode: "paper" })), "Agent activity · Paper");
  });
  void it("says how long ago in plain words", () => {
    const now = Date.parse("2026-12-13T12:00:00.000Z");
    const ago = (s: number) => timeAgo(new Date(now - s * 1000).toISOString(), now);
    assert.equal(ago(5), "Just now");
    assert.equal(ago(60), "1 minute ago");
    assert.equal(ago(12 * 60), "12 minutes ago");
    assert.equal(ago(3600), "1 hour ago");
    assert.equal(ago(3 * 86_400), "3 days ago");
  });
  void it("toasts only unread rows that arrived after the first load", () => {
    const list = [item({ id: "c" }), item({ id: "b", read: true }), item({ id: "a" })];
    assert.deepEqual(newArrivals(null, list), []);
    assert.deepEqual(
      newArrivals(new Set(["a"]), list).map((i) => i.id),
      ["c"],
    );
    assert.deepEqual(newArrivals(new Set(["a", "b", "c"]), list), []);
  });
  void it("caps the badge", () => {
    assert.equal(badgeText(0), null);
    assert.equal(badgeText(3), "3");
    assert.equal(badgeText(12), "9+");
  });
});

void describe("the agent record's exposure line", () => {
  void it("says how far exposure moved, and nothing when it cannot know", async () => {
    const { exposureChange } = await import("./inbox-core.ts");
    assert.equal(exposureChange(100, 75), "25% reduction in exposure");
    assert.equal(exposureChange(50, 150), "200% increase in exposure");
    assert.equal(exposureChange(0, 100), "New exposure");
    assert.equal(exposureChange(100, 0), "Exposure closed");
    assert.equal(exposureChange(null, 75), null);
    assert.equal(exposureChange(75, 75), null);
  });
});
