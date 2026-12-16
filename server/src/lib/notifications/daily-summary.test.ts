import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  NO_ACTIVITY,
  addActivity,
  dailySummaryItem,
  runDailySummary,
  type DailyCounts,
} from "./daily-summary.ts";
import type { InboxItem } from "./inbox.ts";
import type { DB } from "../../db/client.ts";

void describe("the daily portfolio summary", () => {
  void it("says nothing on a day with no recorded activity", () => {
    assert.equal(dailySummaryItem(NO_ACTIVITY, "2026-12-14"), null);
  });

  void it("counts trades, agent actions, settlements and failures, naming the paper share", () => {
    const item = dailySummaryItem(
      {
        liveTrades: 1,
        paperTrades: 2,
        liveAgentActions: 0,
        paperAgentActions: 1,
        liveSettlements: 1,
        paperSettled: 2,
        paperWon: 1,
        failed: 1,
      },
      "2026-12-14",
    );
    assert.equal(
      item?.body,
      "3 trades filled (2 paper), your agent acted 1 time (1 paper), " +
        "3 positions settled (2 paper, 1 won), 1 action did not go through.",
    );
    assert.equal(item.tag, "daily:2026-12-14");
    assert.equal(item.topic, "summary");
    assert.equal(item.tone, "warning");
  });

  void it("sorts activity rows by who acted and how they ended", () => {
    const c: DailyCounts = { ...NO_ACTIVITY };
    addActivity(c, { kind: "market_buy", status: "completed", actor: "user", n: 2 });
    addActivity(c, { kind: "market_sell", status: "completed", actor: "agent", n: 1 });
    addActivity(c, { kind: "hedge", status: "completed", actor: "agent", n: 1 });
    addActivity(c, { kind: "settlement", status: "completed", actor: "system", n: 3 });
    addActivity(c, { kind: "market_buy", status: "failed", actor: "user", n: 1 });
    addActivity(c, { kind: "market_buy", status: "pending", actor: "user", n: 9 });
    addActivity(c, { kind: "settlement", status: "failed", actor: "system", n: 4 });
    assert.deepEqual([c.liveTrades, c.liveAgentActions, c.liveSettlements, c.failed], [2, 2, 3, 1]);
  });

  void it("writes one summary per active user, and none the second time that day", async () => {
    const stored: { userId: string; item: InboxItem }[] = [];
    const seen = new Set<string>();
    const deps = {
      counts: () =>
        Promise.resolve(
          new Map<string, DailyCounts>([
            ["u1", { ...NO_ACTIVITY, paperTrades: 1 }],
            ["u2", { ...NO_ACTIVITY }],
          ]),
        ),
      store: {
        insert: (userId: string, item: InboxItem) => {
          const key = `${userId}|${item.tag}`;
          if (seen.has(key)) return Promise.resolve(false);
          seen.add(key);
          stored.push({ userId, item });
          return Promise.resolve(true);
        },
      },
    };
    const now = new Date("2026-12-14T13:05:00Z");
    const first = await runDailySummary({} as unknown as DB, now, deps);
    const second = await runDailySummary({} as unknown as DB, now, deps);
    assert.deepEqual(first, { day: "2026-12-14", usersWithActivity: 2, written: 1 });
    assert.equal(second.written, 0);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.item.body, "1 trade filled (1 paper).");
  });
});
