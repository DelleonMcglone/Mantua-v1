import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { ConfirmationStore, onPreviewSaved } = await import("../agent/confirmation-store.ts");
const { approvalItem } = await import("./approval-requests.ts");
const { distinctHoldings, probabilityItem, runProbabilityAlerts } =
  await import("./probability-alerts.ts");
type Holding = import("./probability-alerts.ts").Holding;
type InboxItem = import("./inbox.ts").InboxItem;
type DB = import("../../db/client.ts").DB;

void describe("agent authorization requests", () => {
  void it("are announced when a preview is saved, and a failing listener cannot break the save", async () => {
    const seen: string[] = [];
    onPreviewSaved(() => {
      throw new Error("listener down");
    });
    onPreviewSaved((p) => seen.push(p.previewId));
    const store = new ConfirmationStore({ client: null });
    const preview = await store.savePreview({
      sessionId: "s1",
      kind: "market_trade",
      tool: "execute_trade",
      argsHash: "h",
      simulation: null,
      summary: "buy 25.00 USDC of game 1 outcome 0",
    });
    assert.deepEqual(seen, [preview.previewId]);
    assert.equal((await store.pendingPreview("s1"))?.previewId, preview.previewId);
  });

  void it("say the agent is waiting and that nothing happens without the user", () => {
    const item = approvalItem({ previewId: "p1", kind: "market_trade", summary: "x" });
    assert.equal(item.tag, "approval:p1");
    assert.equal(item.topic, "approval");
    assert.match(item.body, /prepared a trade and is waiting for you to confirm it in the chat/);
    assert.match(item.body, /Nothing happens until you do\. The preview expires in 10 minutes\./);
    const combo = approvalItem({ previewId: "p2", kind: "combo", summary: "combo A + B" });
    assert.match(combo.body, /a combo \(combo A \+ B\)/);
  });
});

const holding: Holding = {
  userId: "u1",
  providerEventId: "g1",
  league: "nfl",
  side: 0,
  team: "Eagles",
  mode: "live",
};

void describe("market probability alerts", () => {
  void it("stay quiet under five points", () => {
    assert.equal(probabilityItem(holding, { fromBps: 6200, toBps: 5800 }, "2026-12-14"), null);
  });

  void it("report a fall on the held side as a warning, from the recorded line", () => {
    const item = probabilityItem(holding, { fromBps: 6200, toBps: 5400 }, "2026-12-14");
    assert.equal(item?.title, "Eagles win probability fell 8 points");
    assert.equal(item.tone, "warning");
    assert.equal(item.topic, "market");
    assert.match(item.body, /moved from 62% to 54% in the last 24 hours\. You hold a position/);
    assert.equal(item.tag, "prob:g1:0:2026-12-14:down");
  });

  void it("read the away side as the other half of the home line", () => {
    const away = probabilityItem(
      { ...holding, side: 1, team: "Cowboys", mode: "paper" },
      { fromBps: 6200, toBps: 5400 },
      "2026-12-14",
    );
    assert.equal(away?.title, "Cowboys win probability rose 8 points");
    assert.equal(away.tone, "info");
    assert.equal(away.mode, "paper");
    assert.match(away.body, /from 38% to 46%.*paper position/);
  });

  void it("count a side held live and on paper once, as live", () => {
    const out = distinctHoldings([{ ...holding, mode: "paper" }, holding, { ...holding, side: 1 }]);
    assert.deepEqual(
      out.map((h) => `${String(h.side)}:${h.mode}`),
      ["0:live", "1:live"],
    );
  });

  void it("write one alert per holder and nothing on the next pass that day", async () => {
    const stored: InboxItem[] = [];
    const seen = new Set<string>();
    const deps = {
      holdings: () =>
        Promise.resolve([holding, { ...holding, userId: "u2", providerEventId: "g2" }]),
      moves: () => Promise.resolve(new Map([["g1", { fromBps: 5000, toBps: 5600 }]])),
      store: {
        insert: (userId: string, item: InboxItem) => {
          const key = `${userId}|${item.tag}`;
          if (seen.has(key)) return Promise.resolve(false);
          seen.add(key);
          stored.push(item);
          return Promise.resolve(true);
        },
      },
    };
    const now = new Date("2026-12-14T12:00:00Z");
    assert.equal(await runProbabilityAlerts({} as unknown as DB, now, deps), 1);
    assert.equal(await runProbabilityAlerts({} as unknown as DB, now, deps), 0);
    assert.equal(stored[0]?.title, "Eagles win probability rose 6 points");
  });
});
