/** What a Sports Agent step draws, with and without the server's `display: "card"`. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_FACTS,
  BASKET,
  BASKET_FILLS,
  EXIT_PREVIEW,
  NAMED,
  PART_CARDS,
} from "../analyze/facts/agent-fixtures.ts";
import type { FactCard } from "../analyze/facts/fact-card.ts";
import { FACTS } from "../analyze/facts/fact-fixtures.ts";
import { learnNamed, NO_NAMES } from "../analyze/facts/known-names.ts";
import { simulationCard, type SimulationResult } from "./agent-cards.ts";
import { actionTitle, cardDetail, withNames } from "./card-details.ts";
import { confirmRefusal } from "./confirm-check.ts";
import { stepFailure } from "./step-failure.ts";
import { mayRetry, stepView, type ToolStep } from "./step-view.ts";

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

const names = learnNamed(NO_NAMES, NAMED);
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
      assert.doesNotMatch(detail(tool, data), /40170050|0xfeed|undefined|null|NaN|bps|—/, tool);
  });
  void it("a trade preview names the game and the side", () => {
    const s = detail("mantua_simulate_trade", PART_CARDS.mantua_simulate_trade);
    assert.match(s, /Side: Mesa Foxes\nGame: Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET/);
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
    const s = detail("mantua_preview_action", EXIT_PREVIEW);
    assert.match(s, /Market: Harbor Gulls to beat Mesa Foxes/);
    assert.match(s, /reaches: 70\.0%[\s\S]*falls to: 40\.0%[\s\S]*Most it may move: \$1,000\.00/);
    assert.match(s, /Game: Mesa Foxes at Harbor Gulls, Thu, Dec 10/);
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
    const { legs } = withNames("mantua_simulate_basket", BASKET, names) as typeof BASKET;
    // The label says another team: the side comes from the leg itself.
    assert.deepEqual(
      legs.map((l) => l.label),
      [
        "Mesa Foxes to beat Harbor Gulls, Thu, Dec 10, 8:15 PM ET",
        "Draw, Harbor Gulls v Mesa Foxes, Thu, Dec 10, 8:15 PM ET",
      ],
    );
    assert.deepEqual(
      withNames("mantua_paper_trade", { fill: { usdc: 5, externalMarketId: "KX-1" } }, names),
      { fill: { usdc: 5, externalMarketId: null } },
    );
  });
});

const job = { provider: `0x${"1".repeat(40)}`, evaluator: `0x${"2".repeat(40)}`, description: "A" };
const action = (tool: string, args: unknown) => ({ tool, args, previewId: "p1" });
const refusal = (tool: string, data: unknown, known = names) => confirmRefusal(tool, data, known);
const acts = (tool: string, args: unknown) => refusal("mantua_preview_action", action(tool, args));

void describe("Confirm is offered only for what the card shows", () => {
  const { mantua_simulate_trade: sim, mantua_preview_action: send } = PART_CARDS;
  void it("with the server's names, and never without them", () => {
    for (const [tool, data] of [
      ["mantua_simulate_trade", sim],
      ["mantua_simulate_basket", BASKET],
      ["mantua_preview_action", EXIT_PREVIEW],
    ] as const) {
      assert.equal(refusal(tool, data), null, tool);
      assert.match(refusal(tool, data, NO_NAMES) ?? "", /could not name .* Ask again\.$/, tool);
      assert.notEqual(refusal(tool, { ...data, previewId: null }), null, tool);
    }
    const unknownLeg = { ...BASKET.legs[1], providerEventId: "401700999" };
    assert.notEqual(
      refusal("mantua_simulate_basket", { ...BASKET, legs: [BASKET.legs[0], unknownLeg] }),
      null,
    );
  });
  void it("an exit needs a level and the most it may move", () => {
    const { takeProfitBps, stopBps, ...none } = EXIT_PREVIEW.args;
    assert.match(acts("mantua_arm_exit", none) ?? "", /nothing to confirm/);
    assert.equal(acts("mantua_arm_exit", { ...none, takeProfitBps }), null);
    assert.equal(acts("mantua_arm_exit", { ...none, stopBps }), null);
    assert.notEqual(acts("mantua_arm_exit", { ...none, stopBps, capUsd: undefined }), null);
  });
  void it("each action needs its own fields, and one that is not known is refused", () => {
    assert.equal(refusal("mantua_preview_action", send), null);
    for (const key of ["to", "amount", "token"])
      assert.notEqual(acts("send", { ...send.args, [key]: undefined }), null, key);
    assert.equal(acts("create_job", job), null);
    for (const key of Object.keys(job))
      assert.notEqual(acts("create_job", { ...job, [key]: undefined }), null, key);
    assert.equal(acts("fund_job", { jobId: "12", amountUsdc: "5" }), null);
    assert.notEqual(acts("fund_job", { jobId: "12" }), null);
    assert.equal(acts("settle_job", { jobId: "12" }), null);
    assert.notEqual(acts("settle_job", {}), null);
    for (const args of [null, "x", {}, { a: { b: 1 } }])
      assert.notEqual(acts("mantua_other", args), null);
  });
  void it("shows amounts to the last digit, the job's expiry and the reason", () => {
    const said = (tool: string, args: unknown) => detail("mantua_preview_action", { tool, args });
    assert.match(said("send", { ...send.args, amount: "5.123456" }), /Amount: 5\.123456 USDC/);
    assert.match(said("create_job", job), /Expires after: 7 days/);
    assert.match(said("create_job", { ...job, expiresInSeconds: 5400 }), /after: 90 minutes/);
    assert.match(said("fund_job", { jobId: "12", amountUsdc: "5.129" }), /\$5\.129/);
    assert.match(said("settle_job", { jobId: "12", reason: "0xab" }), /Reason: 0xab/);
    const trade = { ...sim, amountRaw: "10123456" } as unknown as SimulationResult;
    assert.equal(simulationCard(trade, "Mesa Foxes").title, "Buy $10.123456 of Mesa Foxes YES");
    assert.equal(simulationCard(trade).title, "Buy $10.12 of away YES");
    assert.match(detail("mantua_simulate_basket", BASKET), /together: \$15\.123456/);
  });
});

void describe("what failed, and what is not known yet", () => {
  const failed = (tool: string, over: Partial<ToolStep> = {}) =>
    stepFailure(step(tool, undefined, { status: "error", ...over }), undefined);
  void it("never calls an unknown outcome failed, nor says to try again", () => {
    for (const error of [
      "This was sent but is not confirmed yet.",
      "Please try again.",
      undefined,
    ]) {
      const { title, text, tone } = failed("mantua_execute_combo", {
        display: "card",
        outcomeUnknown: true,
        ...(error === undefined ? {} : { error }),
      });
      assert.equal(title, "Not confirmed yet");
      assert.equal(tone, "warn");
      assert.doesNotMatch(text, /fail|try again/i);
    }
  });
  void it("a flagged failure has a readable title, an unflagged one the title it had", () => {
    assert.equal(
      failed("mantua_build_combo", { display: "card" }).title,
      "Building the combo failed",
    );
    assert.equal(failed("mantua_other", { display: "card" }).title, "This step failed");
    assert.equal(failed("mantua_build_combo").title, "mantua_build_combo failed");
  });
  void it("a basket leg without an answer is not a failed one", () => {
    const { legs } = withNames("mantua_execute_basket", BASKET_FILLS, names) as {
      legs: { unknown?: true; error: string | null }[];
    };
    assert.equal(legs[0].unknown, undefined);
    assert.equal(legs[1].unknown, true);
    assert.doesNotMatch(legs[1].error ?? "", /terminal|fail|0b1c/);
    const refused = { ...BASKET_FILLS.legs[1], error: "That is over your daily limit." };
    assert.deepEqual(withNames("mantua_execute_basket", { legs: [refused] }, names), {
      legs: [{ ...refused, label: "Draw, Harbor Gulls v Mesa Foxes, Thu, Dec 10, 8:15 PM ET" }],
    });
  });
  void it("a comparison says who is not in the list, not that no game exists", () => {
    const rows = [{ team: "Harbor Gulls", game: "Mesa Foxes @ Harbor Gulls" }];
    const s = detail("mantua_compare_markets", { rows, requestedTeams: ["Harbor Gulls", "Bears"] });
    assert.match(s, /Not in the list shown: Bears\./);
    assert.doesNotMatch(s, /No game/);
  });
});

void it("a failed turn with an action done, running or unanswered has no Try again", () => {
  const s = (over: Partial<ToolStep>): ToolStep => ({
    id: "1",
    tool: "send",
    args: {},
    status: "error",
    display: "card",
    ...over,
  });
  assert.equal(mayRetry([s({}), s({ tool: "nfl_research", status: "ok" })]), true);
  assert.equal(mayRetry([s({ outcomeUnknown: true })]), false);
  const preview = {
    tool: "mantua_simulate_trade",
    status: "ok",
    data: { previewId: "p" },
  } as const;
  assert.equal(mayRetry([s(preview)]), false);
  for (const status of ["ok", "running"] as const) assert.equal(mayRetry([s({ status })]), false);
  const { display: _, ...plain } = s({ tool: "mantua_paper_trade", status: "ok" });
  assert.equal(mayRetry([plain]), true, "with the flag off, as it was");
});
