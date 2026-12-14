import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { notifyUser, type DispatchDeps } from "../push/dispatch.ts";
import { messageFor } from "../push/notifications.ts";
import { pushEventForActivity } from "../push/activity-bridge.ts";
import { failureItemFor, inboxItemFor, inboxView, type InboxItem } from "./inbox.ts";

const trade = messageFor({ kind: "trade_confirmed", summary: "bought Bears YES", txHash: "0xAB" });

function deps(over: Partial<DispatchDeps> = {}): DispatchDeps & { stored: InboxItem[] } {
  const stored: InboxItem[] = [];
  const seen = new Set<string>();
  return {
    stored,
    keys: null,
    store: {
      subscriptionsFor: () => Promise.resolve([]),
      claimDelivery: () => Promise.resolve(true),
      remove: () => Promise.resolve(),
    },
    send: () => Promise.resolve({ status: "sent" }),
    inbox: {
      insert: (userId, item) => {
        const key = `${userId}|${item.tag}`;
        if (seen.has(key)) return Promise.resolve(false);
        seen.add(key);
        stored.push(item);
        return Promise.resolve(true);
      },
    },
    ...over,
  };
}

void describe("the in-app notification inbox", () => {
  void it("keeps a confirmed trade even when push is off, and keeps it once", async () => {
    const d = deps();
    const first = await notifyUser(d, "u1", trade);
    await notifyUser(d, "u1", trade);
    assert.equal(first.outcome, "disabled");
    assert.equal(d.stored.length, 1);
    assert.deepEqual(d.stored[0], {
      tag: "trade:0xab",
      topic: "trades",
      mode: "live",
      tone: "success",
      title: "Trade executed",
      body: "You bought Bears YES.",
      url: "/?open=profile",
    });
  });
  void it("a failing inbox never stops the push", async () => {
    const d = deps({ inbox: { insert: () => Promise.reject(new Error("db down")) } });
    assert.equal((await notifyUser(d, "u1", trade)).outcome, "disabled");
  });
  void it("does not keep the push test, and marks a win and a position alert by tone", () => {
    assert.equal(inboxItemFor(messageFor({ kind: "test", nonce: "n" })), null);
    const won = messageFor({
      kind: "settlement",
      summary: "Bears YES settled",
      ref: "r",
      won: true,
    });
    assert.equal(inboxItemFor(won)?.tone, "success");
    const alert = messageFor({
      kind: "position_alert",
      league: "nfl",
      eventId: "e",
      marketId: "m",
      side: 0,
      team: "Bears",
      entryCents: 60,
      priceCents: 50,
      bucket: -1,
    });
    assert.equal(inboxItemFor(alert)?.tone, "warning");
    assert.equal(inboxItemFor(trade, "paper")?.mode, "paper");
  });
  void it("turns a failed trade or agent action into an alert, and nothing else", () => {
    const base = { id: "a1", summary: "Buy Bears YES for $20", txHash: null, refId: "ref-1" };
    const mine = failureItemFor({ ...base, kind: "market_buy", actor: "user" });
    assert.equal(mine?.title, "Trade did not go through");
    assert.equal(mine.tone, "error");
    assert.equal(mine.tag, "failed:ref-1:market_buy");
    assert.equal(mine.body, "Buy Bears YES for $20. Nothing was charged for it.");
    const agent = failureItemFor({ ...base, kind: "hedge", actor: "agent" });
    assert.equal(agent?.topic, "agent");
    assert.equal(failureItemFor({ ...base, kind: "deposit", actor: "user" }), null);
  });
  void it("a failed entry is never reported as a confirmed event", () => {
    assert.equal(
      pushEventForActivity({
        id: "a1",
        kind: "market_buy",
        actor: "user",
        status: "failed",
        summary: "s",
        txHash: "0x1",
        refId: null,
        positionRef: null,
        data: {},
      }),
      null,
    );
  });
  void it("returns a row without the user or the tag", () => {
    const view = inboxView({
      id: "n1",
      topic: "trades",
      mode: "live",
      tone: "success",
      title: "Trade executed",
      body: "b",
      url: "/",
      createdAt: new Date("2026-12-13T00:00:00Z"),
      readAt: null,
    });
    assert.deepEqual(Object.keys(view).sort(), [
      "body",
      "createdAt",
      "detail",
      "id",
      "mode",
      "read",
      "title",
      "tone",
      "topic",
      "url",
    ]);
    assert.equal(view.read, false);
  });
});
