/** What a Sports Agent step draws, with and without the server's `display: "card"`. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AGENT_FACTS, MARKETS, PART_CARDS } from "../analyze/facts/agent-fixtures.ts";
import type { FactCard } from "../analyze/facts/fact-card.ts";
import { FACTS } from "../analyze/facts/fact-fixtures.ts";
import { learnNames, NO_NAMES } from "../analyze/facts/known-names.ts";
import { actionTitle, cardDetail, withNames } from "./card-details.ts";
import { stepView, type ToolStep } from "./step-view.ts";

const step = (tool: string, data: unknown, over: Partial<ToolStep> = {}): ToolStep => ({
  id: "t1",
  tool,
  args: {},
  status: "ok",
  data,
  ...over,
});
const plain = (tool: string, data: unknown) => stepView(step(tool, data)).kind;
const flagged = (tool: string, data: unknown) => stepView(step(tool, data, { display: "card" }));

const PILLS = [
  "get_player_stats",
  "mantua_search_markets",
  "mantua_get_market",
  "get_market_price",
  "get_market_history",
  "get_market_volume",
  "get_market_liquidity",
];
const SILENT = ["mantua_compare_markets", "mantua_social_posts"];

void describe("a step without the flag draws what it always did", () => {
  void it("a source is its pill alone", () => {
    for (const tool of PILLS)
      assert.deepEqual(stepView(step(tool, {})), { kind: "pill", facts: false });
  });
  void it("a result that is not ok draws nothing, a damaged one its line", () => {
    assert.equal(plain("mantua_slate_intelligence", { status: "unknown_league" }), "nothing");
    assert.equal(plain("mantua_prediction_market_prices", { status: "ok" }), "unreadable");
    assert.equal(plain("manage_wallet", AGENT_FACTS.manage_wallet), "nothing");
  });
  void it("a tool without a card, or with an empty one, goes to its card, which draws nothing", () => {
    for (const tool of ["mantua_build_combo", "mantua_list_exits", ...SILENT])
      assert.equal(plain(tool, AGENT_FACTS[tool as keyof typeof AGENT_FACTS]), "card");
  });
});

void describe("a flagged step is always on the page", () => {
  void it("a source is its pill and its facts", () => {
    for (const tool of PILLS)
      assert.deepEqual(flagged(tool, AGENT_FACTS[tool as keyof typeof AGENT_FACTS]), {
        kind: "pill",
        facts: true,
      });
  });
  void it("every tool without a card, or with a silent one, is facts", () => {
    for (const [tool, data] of Object.entries(AGENT_FACTS))
      if (!PILLS.includes(tool)) assert.equal(flagged(tool, data).kind, "facts", tool);
  });
  void it("a result that is not a finding is facts, and a schedule game's analysis too", () => {
    for (const tool of [
      "mantua_analyze_market",
      "mantua_slate_intelligence",
      "mantua_prediction_market_prices",
      "mantua_research_further",
      "mantua_social_posts",
      "mantua_simulate_trade",
    ])
      for (const status of ["not_found", "ambiguous", "unavailable"])
        assert.equal(flagged(tool, { status }).kind, "facts", `${tool} ${status}`);
    assert.equal(flagged("mantua_analyze_market", FACTS.mantua_analyze_market).kind, "facts");
  });
  void it("keeps the tool's own card where it has one, and says a damaged one is unreadable", () => {
    for (const [tool, data] of Object.entries(PART_CARDS))
      assert.equal(flagged(tool, data).kind, "card", tool);
    assert.equal(flagged("mantua_prediction_market_prices", { status: "ok" }).kind, "unreadable");
  });
  void it("a step still running or failed is not a result", () => {
    const of = (status: ToolStep["status"], tool: string) =>
      stepView(step(tool, undefined, { status, display: "card" }));
    assert.equal(of("running", "mantua_build_combo").kind, "running");
    assert.equal(of("error", "mantua_build_combo").kind, "error");
    assert.deepEqual(of("error", "get_market_price"), { kind: "pill", facts: false });
  });
});

const names = learnNames(NO_NAMES, MARKETS);
const seen = (c: FactCard | null): string =>
  c === null
    ? ""
    : [
        ...c.pairs.map((p) => `${p.label}: ${p.value}`),
        ...c.facts,
        ...c.tables.flatMap((t) => [t.heading, ...t.rows.map((r) => r.join(" | "))]),
        ...c.notes,
      ].join("\n");
const detail = (tool: string, data: unknown): string => seen(cardDetail(tool, data, names));

void describe("what a card leaves to the reply's words", () => {
  void it("holds no ids, raw values or em dashes", () => {
    for (const [tool, data] of Object.entries(PART_CARDS))
      assert.doesNotMatch(detail(tool, data), /sr:match|0xfeed|undefined|null|NaN|bps|—/, tool);
  });
  void it("a trade preview names the game and the side", () => {
    const s = detail("mantua_simulate_trade", PART_CARDS.mantua_simulate_trade);
    assert.match(s, /Game: Mesa Foxes at Harbor Gulls\nSide: Mesa Foxes/);
    assert.match(s, /Preview valid until: Thu, Dec 10, 12:05 PM ET/);
    const blocked = { ...PART_CARDS.mantua_simulate_trade, executable: false };
    assert.match(detail("mantua_simulate_trade", blocked), /cannot be made right now/);
  });
  void it("a transfer preview shows the whole address and the amount", () => {
    assert.equal(
      detail("mantua_preview_action", PART_CARDS.mantua_preview_action),
      "Amount: 5 USDC\nTo: 0x00000000000000000000000000000000000000aa",
    );
    assert.equal(actionTitle("send"), "send from your agent wallet");
  });
  void it("an exit preview names the market and the levels", () => {
    const args = {
      marketId: "0xfeed01",
      side: "yes",
      takeProfitBps: 7000,
      stopBps: 4000,
      capUsd: 25,
    };
    const s = detail("mantua_preview_action", { tool: "mantua_arm_exit", args });
    assert.match(s, /Market: Harbor Gulls to beat Mesa Foxes/);
    assert.match(s, /reaches: 70\.0%[\s\S]*falls to: 40\.0%[\s\S]*\$25\.00/);
  });
  void it("a refused paper trade shows what was asked and the limits", () => {
    const s = detail("mantua_paper_trade", PART_CARDS.mantua_paper_trade);
    assert.match(s, /Side: Harbor Gulls\nLargest paper trade: \$50\.00/);
  });
  void it("the portfolio lists every position and counts the unpriced", () => {
    const s = detail("mantua_get_portfolio", PART_CARDS.mantua_get_portfolio);
    assert.match(s, /Harbor Gulls to win \| YES \| 40/);
    assert.match(s, /Mesa Foxes to win \| NO \| 40/);
    assert.match(s, /1 position has no price now/);
  });
  void it("the track record lists each market by name", () => {
    const s = detail("mantua_get_performance", PART_CARDS.mantua_get_performance);
    assert.match(s, /Return on settled markets: 65\.0%/);
    assert.match(s, /Harbor Gulls to beat Mesa Foxes \| Won \| \$20\.00/);
  });
  void it("a damaged result never throws", () => {
    for (const [tool, data] of Object.entries(PART_CARDS))
      for (const k of Object.keys(data))
        for (const v of [null, 7, "x", [], {}, [null], [{}]])
          assert.doesNotMatch(detail(tool, { ...data, [k]: v }), /undefined|NaN|\[object/);
    assert.equal(cardDetail("mantua_slate_intelligence", {}, names), null);
  });
  void it("puts names where a card would print an id", () => {
    const legs = [{ label: null, providerEventId: "sr:match:501", outcomeIndex: 0 }];
    assert.deepEqual(withNames("mantua_simulate_basket", { legs }, names), {
      legs: [{ ...legs[0], label: "Harbor Gulls, Mesa Foxes at Harbor Gulls" }],
    });
    assert.deepEqual(
      withNames("mantua_paper_trade", { fill: { usdc: 5, externalMarketId: "KX-1" } }, names),
      { fill: { usdc: 5, externalMarketId: null } },
    );
  });
});
