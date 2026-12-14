import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  agentDetailOf,
  liveAgentDetail,
  paperFillItem,
  paperSettlementItem,
  type PaperFillFacts,
} from "./agent-detail.ts";
import { inboxPrefs, inboxView, inboxWanted } from "./inbox.ts";

const fill: PaperFillFacts = {
  fillId: "f1",
  actor: "user",
  direction: "buy",
  outcomeLabel: "Philadelphia Eagles",
  usdc: 100,
  fillPriceBps: 6200,
  marketSource: "polymarket",
  previousExposureUsd: 0,
  currentExposureUsd: 100,
  thesis: null,
  fromChat: true,
};

void describe("paper trade notifications", () => {
  void it("confirm a user's fill as a paper trade, with the recorded stake and price", () => {
    const item = paperFillItem(fill);
    assert.equal(item.mode, "paper");
    assert.equal(item.topic, "trades");
    assert.equal(item.title, "Paper trade filled");
    assert.equal(
      item.body,
      "Your $100.00 simulated position on Philadelphia Eagles was filled at 62¢.",
    );
    assert.equal(item.tag, "paper-fill:f1");
    assert.equal(item.data, undefined);
  });

  void it("record what the agent did: exposure before and after, reason, trigger, authorization", () => {
    const item = paperFillItem({
      ...fill,
      fillId: "f2",
      actor: "agent",
      direction: "sell",
      usdc: 26,
      previousExposureUsd: 100,
      currentExposureUsd: 75,
      thesis: "The line moved after the injury report.",
      fromChat: false,
    });
    assert.equal(item.topic, "agent");
    assert.equal(item.title, "Agent reduced your position");
    assert.match(item.body, /from \$100\.00 to \$75\.00/);
    const detail = agentDetailOf(item.data);
    assert.deepEqual(detail, {
      status: "executed",
      action: "Reduce position exposure",
      previousExposureUsd: 100,
      currentExposureUsd: 75,
      reason: "The line moved after the injury report.",
      trigger: "Scheduled agent run",
      authorization: "Your paper trading policy",
      executionMode: "Paper trading",
      marketSource: "Polymarket",
      reference: null,
    });
  });

  void it("name the four agent actions by what happened to the position", () => {
    const title = (over: Partial<PaperFillFacts>) =>
      paperFillItem({ ...fill, actor: "agent", ...over }).title;
    assert.equal(title({}), "Agent opened a position");
    assert.equal(
      title({ previousExposureUsd: 50, currentExposureUsd: 150 }),
      "Agent increased your position",
    );
    assert.equal(
      title({ direction: "sell", previousExposureUsd: 50, currentExposureUsd: 0 }),
      "Agent closed your position",
    );
  });

  void it("leave the reason empty when none was recorded, rather than write one", () => {
    const item = paperFillItem({ ...fill, actor: "agent", thesis: "  " });
    assert.equal(agentDetailOf(item.data)?.reason, null);
  });

  void it("report a settlement by its result", () => {
    const base = { positionId: "p1", outcomeLabel: "Bears", settledAtMs: 5 };
    const won = paperSettlementItem({ ...base, won: true, settlementUsd: 161.29 });
    assert.equal(won.tone, "success");
    assert.match(won.body, /won\. \$161\.29 of simulated proceeds/);
    assert.equal(won.mode, "paper");
    const lost = paperSettlementItem({ ...base, won: false, settlementUsd: 0 });
    assert.match(lost.body, /lost\. Nothing was paid out\./);
    const voided = paperSettlementItem({ ...base, won: null, settlementUsd: 50 });
    assert.equal(voided.title, "Market voided");
    assert.equal(won.tag, "paper-settled:p1:5");
  });
});

void describe("the agent record", () => {
  void it("is absent on a row that has none, and reaches the API on one that does", () => {
    assert.equal(agentDetailOf({}), null);
    assert.equal(agentDetailOf({ agentDetail: { reason: "x" } }), null);
    const row = {
      id: "1",
      topic: "agent",
      mode: "live",
      tone: "info",
      title: "Your agent hedged",
      body: "b",
      url: "/?open=agent",
      createdAt: new Date(0),
      readAt: null,
      data: {
        agentDetail: liveAgentDetail({ kind: "hedge", summary: "sold 10 YES", txHash: "0xab" }),
      },
    };
    const view = inboxView(row);
    assert.equal(view.detail?.executionMode, "Live");
    assert.equal(view.detail.trigger, "A hedge strategy you armed");
    assert.equal(view.detail.reference, "0xab");
    assert.equal(view.detail.reason, null);
    assert.equal(inboxView({ ...row, data: {} }).detail, null);
  });

  void it("claims no trigger or authorization for a live trade that recorded none", () => {
    const d = liveAgentDetail({ kind: "market_buy", summary: "bought Bears YES", txHash: null });
    assert.equal(d.trigger, null);
    assert.equal(d.authorization, null);
  });
});

void describe("inbox preferences", () => {
  void it("are all on until the user switches one off", () => {
    assert.equal(Object.values(inboxPrefs(null)).every(Boolean), true);
    assert.equal(inboxPrefs({ games: false }).games, false);
    assert.equal(inboxWanted({ games: false }, { topic: "games", tone: "info" }), false);
    assert.equal(inboxWanted({ games: false }, { topic: "trades", tone: "success" }), true);
  });
  void it("never drop a failure", () => {
    assert.equal(inboxWanted({ trades: false }, { topic: "trades", tone: "error" }), true);
    assert.equal(inboxWanted({}, { topic: "system", tone: "info" }), true);
  });
});
