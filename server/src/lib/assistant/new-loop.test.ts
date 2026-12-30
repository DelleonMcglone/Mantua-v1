/**
 * B4 — the assistant's new loop on its real path: the rights gate
 * enforcing, one usage record per model call, single-use approvals, time
 * limits, and what of the conversation the model is told. Scripted model,
 * made-up results, no provider and no database.
 */

import assert from "node:assert/strict";
import { z } from "zod";
import { readFileSync } from "node:fs";
import { describe, it, mock } from "node:test";
import Anthropic from "@anthropic-ai/sdk";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { conformanceChecks } = await import("../agent-infra/conformance.ts");
const { memoryRecorder } = await import("../agent-infra/usage-fake.ts");
const { deniedSources, WITHHELD_TEXT } = await import("../inference-gate/gate.ts");
const { diagnosticOf } = await import("../agent-infra/provider.ts");
const { ACTION_TIMED_OUT, MODEL_GRACE_MS, runTurn } = await import("../agent-infra/tool-loop.ts");
const { logger } = await import("../logger.ts");
const { actionsLine, keptOf } = await import("./actions-line.ts");
const { msg, scripted, text, toolUse } = await import("../research/agent-fake.ts");
const { evalAnswer } = await import("./eval-new-loop.ts");
const { assistantProvider } = await import("./model-provider.ts");
const { operatorTurn, toolsOf } = await import("./operator-turn.ts");
const { assistantModel, converseOnNewLoop, operatorApprovals, toldOf, TURN_TIMEOUT_MS } =
  await import("./new-loop.ts");
const { asIfCleared } = await import("./new-loop-fake.ts");
const { ASSISTANT_MODEL } = await import("./prompt.ts");
const { limitsAt } = await import("../risk/policy.ts");
const { env } = await import("../../env.ts");
const { ACTION_TOOL_NAMES, offeredTools, TOOLS } = await import("./tools.ts");
const { sourcesOfTool } = await import("../inference-gate/provenance.ts");
type AssistantTool = import("./registry.ts").AssistantTool;
type Focus = import("./runtime.ts").Focus;
type UsageRow = import("../agent-infra/usage-record.ts").UsageRow;
type ModelRequest = import("../agent-infra/provider.ts").ModelRequest;
type ContentBlock = import("../agent-infra/provider.ts").ContentBlock;
type Behaviour = import("../agent-infra/conformance.ts").Behaviour;

/** Planted in every result: it must never reach the model. */
const SECRET = "SYNTHETIC-SCORE-27-20";
const RESULT = { call: "Wait", netEvUsd: 0.42, interval: [-0.1, 0.95], note: SECRET };
const NONE: Focus = { gameIds: [], note: null };
const ctx = { db: null as never, now: Date.parse("2026-11-29T15:00:00Z"), accountId: "paper-a" };
const say = (t: string) => msg([text(t)], "end_turn");
const fakes = (run: AssistantTool["run"] = () => Promise.resolve(RESULT)): AssistantTool[] =>
  TOOLS.map((t) => ({ ...t, run }));
/** Mantua's own records: none of the assistant's tools holds only those, so one is made up from another surface's name. */
const ownTool = (input: AssistantTool["input"] = z.object({}).strict()): AssistantTool => ({
  name: "get_platform_status",
  description: "[synthetic]",
  kind: "read",
  external: false,
  input,
  run: () => Promise.resolve(RESULT),
});
/** The counts a real reply carries. */
const USAGE = {
  input_tokens: 1_000,
  output_tokens: 100,
  cache_read_input_tokens: 500,
  cache_creation_input_tokens: 200,
  cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 0 },
};
const billed = (m: Anthropic.Message, model = ASSISTANT_MODEL): Anthropic.Message =>
  ({ ...m, model, usage: USAGE }) as unknown as Anthropic.Message;

const ask = (
  steps: Anthropic.Message[],
  over: {
    tools?: AssistantTool[];
    approve?: boolean;
    authorize?: () => boolean | Promise<boolean>;
    message?: string;
    ms?: number;
    turnMs?: number;
    told?: Focus;
    focus?: Focus;
  } = {},
) => {
  const c = scripted(steps);
  const usage = memoryRecorder({ surface: "ops_assistant" });
  const answer = converseOnNewLoop(
    over.message ?? "What's the call?",
    { history: [], focus: over.told ?? NONE },
    over.focus ?? NONE,
    over.tools ?? fakes(),
    ctx,
    {
      model: assistantModel(c, usage.recorder),
      ...(over.approve === false ? {} : { authorizeAction: over.authorize ?? operatorApprovals() }),
      ...(over.authorize ? { authorizeTimeoutMs: 20 } : {}),
      ...(over.turnMs === undefined ? {} : { turnTimeoutMs: over.turnMs }),
      ...(over.ms === undefined ? {} : { toolTimeoutMs: over.ms }),
    },
  );
  return { c, usage, answer };
};

/** The view the model was given as the first result of a request. */
const viewIn = (c: ReturnType<typeof ask>["c"], n: number) => {
  const [block] = c.calls[n]?.messages.at(-1)?.content as { content: string }[];
  assert.ok(block);
  return JSON.parse(block.content) as {
    status: string;
    data?: Record<string, never> & { policy: { maxPctPerPosition: number } };
  };
};

void describe("behind the rights gate", () => {
  void it("the results that may go to the model whole, and those that may not, by name", () => {
    const all = offeredTools({ PORTFOLIO_INTEL: "operator", EXEC_SIM_ROUTING: "operator" });
    assert.ok(all.length > TOOLS.length);
    const named = (whole: boolean) =>
      all
        .map((t) => t.name)
        .filter((n) => (deniedSources(n, "anthropic").length === 0) === whole)
        .sort();
    assert.deepEqual(named(true), [
      "assess_contract",
      "attribution",
      "compare_game",
      "costs",
      "expected_value",
      "exposure",
      "game_market",
      "liquidity",
      "list_games",
      "nfl_research",
      "nfl_table",
      "nfl_week",
      "pnl",
      "portfolio",
      "routing_rehearsal",
      "scenarios",
      "size_position",
      "slate_opportunities",
      "start_paper_order",
    ]);
    assert.deepEqual(named(false), [
      "create_preview",
      "decision_step",
      "decisions",
      "events",
      "open_decision",
      "paper_orders",
      "portfolio_change",
      "portfolio_joint_risk",
      "research_findings",
      "risk_status",
      "thesis",
    ]);
  });

  void it("the risk status counts losses from the ESPN and Sportradar finals: the model reads the written policy, no figure", async () => {
    assert.deepEqual(deniedSources("risk_status", "anthropic"), [
      "espn-site-api",
      "sportradar-nfl",
    ]);
    // It is marked from the venue's books too, as these are.
    for (const tool of ["exposure", "pnl"])
      for (const s of sourcesOfTool(tool) ?? [`${tool} is not classified`])
        assert.ok(sourcesOfTool("risk_status")?.includes(s), s);
    const { c, answer } = ask([
      msg([toolUse("risk_status", {}, "a")], "tool_use"),
      say("The paper risk status is not available right now."),
    ]);
    const a = await answer;
    assert.ok(!JSON.stringify(c.calls).includes(SECRET));
    const seen = viewIn(c, 1);
    assert.equal(seen.status, "shown");
    assert.equal(seen.data?.policy.maxPctPerPosition, limitsAt(ctx.now).maxPctPerPosition);
    assert.ok(JSON.stringify(a.sources).includes(SECRET), "the operator keeps the source");
    assert.deepEqual(a.unread, ["R1"]);
    assert.deepEqual(a.checks.withheld, [
      {
        tool: "risk_status",
        sources: ["espn-site-api", "sportradar-nfl"],
        results: 1,
        chars: JSON.stringify({ ...RESULT, input: {} }).length,
      },
    ]);
  });

  void it("a withheld result: the model reads the notice, the operator keeps the source", async () => {
    const { c, answer } = ask([
      msg([toolUse("research_findings", { gameId: "2026_12_NYJ_MIA" })], "tool_use"),
      say("That information is not available right now."),
    ]);
    const a = await answer;
    assert.equal(a.mode, "model", "an answer that says so passes its check");
    assert.ok(!JSON.stringify(c.calls).includes(SECRET));
    assert.deepEqual([viewIn(c, 1).status, viewIn(c, 1).data], ["shown", undefined]);
    assert.ok(JSON.stringify(a.sources).includes(SECRET));
  });

  void it("a cleared result: the model reads it whole and may quote it, and the answer rules then hold", async () => {
    const read = msg([toolUse("assess_contract", { contractId: "c-1" })], "tool_use");
    const quoted = "Mantua's call is Wait: net EV $0.42, interval −$0.10 to $0.95.";
    const { c, answer } = ask([read, say(quoted)]);
    const a = await answer;
    assert.equal(a.mode, "model");
    assert.equal(a.text, quoted);
    assert.ok(JSON.stringify(c.calls[1]).includes(SECRET));
    assert.deepEqual([a.unread, a.checks.withheld], [[], []]);
    const bare = say("The net EV is $0.42.");
    assert.equal((await ask([read, bare, bare]).answer).mode, "table", "no call, no uncertainty");
  });

  void it("what the model was not given supports nothing it says, and no reason quotes it", async () => {
    const guess = say("Mantua's call is Wait: net EV $0.42, interval −$0.10 to $0.95.");
    const { c, answer } = ask([
      msg([toolUse("research_findings", { gameId: "2026_12_NYJ_MIA" })], "tool_use"),
      guess,
      guess,
    ]);
    const a = await answer;
    assert.equal(a.mode, "table");
    assert.ok(a.text.includes(SECRET), "the operator sees the data itself, as today");
    // The figures are the model's own guess: quoting them tells it nothing it did not write.
    assert.ok(!JSON.stringify(c.calls).includes(SECRET));
  });

  void it("Mantua's own records pass, until a restricted result comes before them", async () => {
    const own = msg([toolUse("get_platform_status", {}, "a")], "tool_use");
    const first = ask([own, say("The platform status holds a call of Wait.")], {
      tools: [...fakes(), ownTool()],
    });
    assert.equal((await first.answer).mode, "model");
    assert.ok(JSON.stringify(first.c.calls[1]).includes(SECRET));
  });

  void it("system text and tool list never change within a turn", async () => {
    const { c, answer } = ask([
      msg([toolUse("compare_game", { gameId: "2026_12_NYJ_MIA" }, "a")], "tool_use"),
      say("It is 70% likely."),
      say("That is not available."),
    ]);
    const a = await answer;
    assert.equal(a.mode, "regenerated");
    assert.deepEqual(a.focus.gameIds, ["2026_12_NYJ_MIA"]);
    for (const r of c.calls) {
      assert.deepEqual(r.system, c.calls[0]?.system);
      assert.deepEqual(r.tools, c.calls[0]?.tools);
    }
  });
});

void describe("what the model is told of the conversation", () => {
  const turn = (message: string, answer: string, tools: string[] | null) => ({
    message,
    answer,
    tools,
  });
  const GAME = "2026_12_NYJ_MIA";
  const focus: Focus = { gameIds: [GAME], note: "n" };

  void it("an answer from a source not cleared, and every one after it, is left out", () => {
    const told = toldOf(
      [
        turn("hello", "Hi.", []),
        turn("status?", "All is well.", ["get_platform_status"]),
        turn("score?", SECRET, ["research_findings"]),
        turn("again?", `As I said, ${SECRET}`, []),
      ],
      10,
      focus,
      "and now?",
    );
    assert.deepEqual(
      told.history.filter((h) => h.role === "assistant").map((h) => h.text),
      ["Hi.", "All is well.", WITHHELD_TEXT, WITHHELD_TEXT],
    );
    assert.deepEqual(told.focus, NONE);
  });

  void it("also when the restricted answer is older than the turns told, or its tools are not known", () => {
    const old = turn("score?", SECRET, ["research_findings"]);
    assert.equal(
      toldOf([old, turn("again?", SECRET, [])], 1, NONE, "x").history[1]?.text,
      WITHHELD_TEXT,
    );
    assert.equal(toldOf([turn("q", SECRET, null)], 5, NONE, "x").history[1]?.text, WITHHELD_TEXT);
    assert.equal(
      toldOf([turn("q", SECRET, ["added_tomorrow"])], 5, NONE, "x").history[1]?.text,
      WITHHELD_TEXT,
    );
    assert.deepEqual(toldOf([old], 0, NONE, "x").history, []);
  });

  void it("a stored turn whose record cannot be read is taken as not cleared", () => {
    for (const bad of [null, undefined, {}, "x", [null], [{ tool: 1 }], [{}]])
      assert.equal(toolsOf(bad), null, JSON.stringify(bad));
    assert.deepEqual(toolsOf([]), []);
    assert.deepEqual(toolsOf([{ tool: "costs" }]), ["costs"]);
  });

  void it("a game withheld from the conversation is not in the system text either", async () => {
    const kept = ask([say("Which game?")], { focus, told: NONE });
    const a = await kept.answer;
    assert.ok(!JSON.stringify(kept.c.calls[0]?.system).includes(GAME));
    assert.deepEqual(a.focus, focus, "the conversation keeps its focus");
  });

  void it("a blank stored answer is not told as a blank message", () => {
    const { history } = toldOf([turn("hi", " ", [])], 5, NONE, "x");
    assert.deepEqual(history, [{ role: "user", text: "hi" }]);
  });

  void it("a game in focus is told when the conversation is clean, or the user typed it", () => {
    assert.deepEqual(toldOf([turn("hi", "Hi.", [])], 5, focus, "x").focus, focus);
    const old = turn(`Compare ${GAME}`, SECRET, ["research_findings"]);
    assert.deepEqual(toldOf([old], 5, focus, "x").focus.gameIds, [GAME]);
  });
});

void describe("actions", () => {
  const preview = (id: string, size = 5) =>
    msg([toolUse("create_preview", { contractId: "c-1", size }, id)], "tool_use");
  const done = say("Open the paper preview to confirm.");

  void it("none runs without the operator's approval, and nothing else is approved", async () => {
    let ran = 0;
    const tools = fakes(() => {
      ran += 1;
      return Promise.resolve({ confirmIn: "/ops/preview?id=pv-1" });
    });
    const a = await ask([preview("a"), done], { tools, approve: false }).answer;
    assert.equal(ran, 0);
    assert.deepEqual(a.sources, []);
    const approve = operatorApprovals();
    assert.equal(approve({ tool: "place_live", input: {}, written: {} }), false);
    for (const tool of ACTION_TOOL_NAMES) {
      assert.equal(approve({ tool, input: { a: 1 }, written: { a: 1 } }), true);
      assert.equal(approve({ tool, input: { a: 1 }, written: { a: 1 } }), false, `${tool}: spent`);
      assert.equal(approve({ tool, input: { a: 2 }, written: { a: 2 } }), true);
      // Two stand-ins of one game: a refusal would say that they are one.
      const game = { gameId: "2026_17_DET_CHI" };
      for (const gameId of ["game-1", "game-2"]) {
        assert.equal(approve({ tool, input: game, written: { gameId } }), true);
        assert.equal(approve({ tool, input: game, written: { gameId } }), false);
      }
    }
  });

  void it("the same action, spelled with or without its defaults, runs once", async () => {
    let ran = 0;
    const tools = fakes(() => {
      ran += 1;
      return Promise.resolve({ confirmIn: "/ops/preview?id=pv-1" });
    });
    const spelled = msg(
      [toolUse("create_preview", { limitPrice: null, size: 5, contractId: "c-1" }, "b")],
      "tool_use",
    );
    const { answer } = ask([preview("a"), spelled, done], { tools });
    const a = await answer;
    assert.equal(ran, 1);
    assert.equal(a.sources.length, 1);
  });
});

void describe("what the model and the operator are told of an action", () => {
  const LINK = "/ops/preview?id=pv-1";
  const preview = (id = "a", size: unknown = 5) =>
    msg([toolUse("create_preview", { contractId: "c-1", size }, id)], "tool_use");
  const made = fakes(() => Promise.resolve({ confirmIn: LINK, note: SECRET }));
  const LINE = `Actions in this request: trade preview (R1): done, open ${LINK}.`;
  const results = (c: ReturnType<typeof ask>["c"], n: number) =>
    (c.calls[n]?.messages.at(-1)?.content as { content: string }[]).map((b) => b.content);

  void it("the model reads that it was done and not to repeat it, and nothing of the result", async () => {
    const { c, answer } = ask([preview(), say("That is not available right now.")], {
      tools: made,
    });
    const a = await answer;
    assert.match(results(c, 1)[0] ?? "", /"asked".*Do not make the call again/);
    assert.ok(!JSON.stringify(c.calls).includes(SECRET));
    assert.ok(!JSON.stringify(c.calls).includes(LINK), "an id that is not one of ours is left out");
    assert.equal(a.mode, "model");
    assert.ok(a.text.includes(LINE), a.text);
  });

  void it("a figure from the receipted result supports nothing the model says", async () => {
    const guess = say("The paper EV is $0.42.");
    const tools = fakes(() => Promise.resolve({ ...RESULT, confirmIn: LINK }));
    const { c, answer } = ask([preview(), guess, guess], { tools });
    assert.equal((await answer).mode, "table");
    assert.doesNotMatch(results(c, 1).join(), /0\.42/);
  });

  void it("a decision step is told as asked for, however it ended and whatever it names", async () => {
    const told = [];
    for (const result of [{ id: 1 }, { error: "Mantua has no data for contract x" }]) {
      const step = { decisionId: "D-00000000-0000-4000-8000-000000000000", kind: "call" };
      const tools = fakes(() => Promise.resolve({ ...step, result, openIn: "/ops/flow?d=D-1" }));
      const { c, answer } = ask(
        [msg([toolUse("decision_step", step, "a")], "tool_use"), say("It was asked for.")],
        { tools },
      );
      await answer;
      told.push(results(c, 1)[0]);
    }
    assert.match(told[0] ?? "", /"status":"asked"/);
    assert.equal(told[0], told[1]);
  });

  void it("the operator reads Mantua's line in every ending", async () => {
    const endings: [string, Anthropic.Message[]][] = [
      ["model", [say("Nothing was done.")]],
      ["regenerated", [say("It is 71%."), say("Nothing was done.")]],
      ["refusal", [msg([], "refusal")]],
      ["table", [say("It is 71%."), say("It is 71%.")]],
      ["table", [msg([text("Nothing")], "max_tokens")]],
    ];
    for (const [mode, after] of endings) {
      const a = await ask([preview(), ...after], { tools: made }).answer;
      assert.equal(a.mode, mode);
      assert.ok(a.text.includes(LINE), `${mode}: ${a.text}`);
    }
    const rounds = Array.from({ length: 25 }, (_, i) =>
      i === 0 ? preview() : msg([toolUse("risk_status", {}, `r${String(i)}`)], "tool_use"),
    );
    const many = await ask(rounds, { tools: made }).answer;
    assert.equal(many.mode, "table");
    assert.ok(many.text.includes(LINE));
    // A repeated id ends the turn without an answer.
    await assert.rejects(ask([preview(), preview()], { tools: made }).answer, (e: Error) =>
      e.message.includes(LINE),
    );
  });

  void it("an action that failed, was refused or ran out of time says so, and the model is told not to repeat it", async () => {
    const cases: [AssistantTool["run"], RegExp][] = [
      [() => Promise.reject(new Error(SECRET)), /\(R1\): reported an error and may be partly done/],
      [() => Promise.resolve({ refused: "no" }), /\(R1\): was not done, its own checks refused it/],
      [
        () => new Promise((r) => setTimeout(r, 40)),
        /\(R1\): did not finish in time and may still take effect/,
      ],
    ];
    for (const [run, line] of cases) {
      const { c, answer } = ask([preview(), say("Not available.")], { tools: fakes(run), ms: 20 });
      assert.match((await answer).text, line);
      assert.match(results(c, 1)[0] ?? "", /"asked".*Do not make the call again/);
      assert.ok(!JSON.stringify(c.calls).includes(SECRET));
    }
    await new Promise((r) => setTimeout(r, 40));
  });

  void it("each action's words: what ran, what failed inside a step, and what only reads", () => {
    const step = (kind: string) => ({ decisionId: "D-1", kind, contractId: null });
    const openIn = "/ops/flow?d=D-1";
    const cases: [string, unknown, unknown, string][] = [
      [
        "decision_step",
        step("call"),
        { result: { id: 1 }, openIn },
        `decision step "call" (R1): done, open ${openIn}`,
      ],
      // runStep answers ok with the module's failure inside.
      [
        "decision_step",
        step("preview"),
        { step: "preview", result: { error: "no book" }, openIn },
        `decision step "preview", which makes a trade preview (R1): reported an error and may be partly done, open ${openIn}`,
      ],
      [
        "decision_step",
        step("size"),
        { result: { error: null }, openIn },
        `decision step "size" (R1): done, open ${openIn}`,
      ],
      [
        "decision_step",
        step("size"),
        { refused: "no contract" },
        'decision step "size" (R1): was not done, its own checks refused it',
      ],
      [
        "decision_step",
        step("thesis"),
        { error: ACTION_TIMED_OUT },
        'decision step "thesis" (R1): did not finish in time and may still take effect',
      ],
      [
        "start_paper_order",
        {},
        { confirmIn: LINK },
        `paper order (R1): ready for you to confirm, open ${LINK}`,
      ],
      [
        "start_paper_order",
        {},
        { error: "no trade preview x" },
        "paper order (R1): not ready, and nothing was placed",
      ],
      [
        "start_paper_order",
        {},
        { error: ACTION_TIMED_OUT },
        "paper order (R1): did not finish in time, and nothing was placed",
      ],
    ];
    for (const [tool, input, data, words] of cases)
      assert.equal(
        actionsLine([{ resultId: "R1", tool, input, data }]),
        `Actions in this request: ${words}. Check these before you ask for one again.`,
      );
    assert.deepEqual(keptOf({ result: { error: "x" }, openIn, note: "y" }), { openIn });
    assert.deepEqual(keptOf({ confirmIn: LINK, note: "y" }), { ran: true, confirmIn: LINK });
  });

  void it("two sizes are two actions, as on the existing loop: both run and both are named", async () => {
    const { answer } = ask([preview("a", 5), preview("b", 6), say("Done.")], { tools: made });
    const a = await answer;
    assert.match(a.text, /trade preview \(R1\): done.*trade preview \(R2\): done/);
  });

  void it("Mantua's own refusals reach the model as they are, and withhold nothing after them", async () => {
    const { c, answer } = ask(
      [
        msg(
          [
            toolUse("research_findings", { game: 1 }, "a"),
            toolUse("no_such_tool", {}, "b"),
            toolUse("create_preview", { contractId: "c-1", size: 5 }, "c"),
          ],
          "tool_use",
        ),
        msg(
          [text("One more."), toolUse("research_findings", { gameId: "2026_12_NYJ_MIA" }, "d")],
          "tool_use",
        ),
        say("Which game?"),
      ],
      { approve: false },
    );
    await answer;
    assert.deepEqual(results(c, 1), [
      '{"error":"invalid input"}',
      '{"error":"no tool no_such_tool"}',
      '{"error":"action not authorized"}',
    ]);
    assert.match(JSON.stringify(c.calls[2]?.messages), /One more\./);
    assert.match(results(c, 2)[0] ?? "", /"own_fields_only","status":"shown"/, "a tool that ran");
  });

  void it("a tool's own words are never told: a break is a failure, nothing found reads as any result", async () => {
    for (const [run, status] of [
      [() => Promise.reject(new Error("invalid input")), "failed"],
      [() => Promise.resolve({ error: "invalid input" }), "shown"],
      [() => Promise.resolve({ error: "Mantua has no data for contract c-1" }), "shown"],
      [() => Promise.resolve({ price: 0.6 }), "shown"],
    ] as [AssistantTool["run"], string][]) {
      const { c, answer } = ask(
        [
          msg([toolUse("research_findings", { gameId: "2026_12_NYJ_MIA" })], "tool_use"),
          say("Not available."),
        ],
        { tools: fakes(run) },
      );
      await answer;
      assert.match(results(c, 1)[0] ?? "", new RegExp(`"own_fields_only","status":"${status}"`));
    }
  });

  void it("an own record is given whole after a view, which withheld nothing the model wrote", async () => {
    const tools = [...fakes(), ownTool(z.object({ note: z.string() }))];
    const guess = say("The platform status is 0.42.");
    const { c, answer } = ask(
      [
        msg([toolUse("research_findings", { gameId: "2026_12_NYJ_MIA" }, "a")], "tool_use"),
        msg([toolUse("get_platform_status", { note: "x" }, "b")], "tool_use"),
        guess,
      ],
      { tools },
    );
    assert.equal((await answer).mode, "model");
    assert.match(results(c, 1)[0] ?? "", /"own_fields_only"/);
    assert.match(results(c, 2)[0] ?? "", /0\.42/);
  });

  void it("approval that does not come in time is none: the action does not run", async () => {
    let ran = 0;
    const tools = fakes(() => {
      ran += 1;
      return Promise.resolve({});
    });
    const { c, answer } = ask([preview(), say("Not done.")], {
      tools,
      authorize: () => new Promise<boolean>(() => undefined),
    });
    const a = await answer;
    assert.equal(ran, 0);
    assert.deepEqual(results(c, 1), ['{"error":"action not authorized"}']);
    assert.equal(a.text, "Not done.");
  });

  void it("a reply's own fields go back whole, after a view as well", async () => {
    const reply = (id: string) =>
      ({
        ...msg(
          [
            { type: "text", text: "Looking.", citations: [{ cited_text: "quoted" }] } as never,
            toolUse("research_findings", { gameId: "2026_12_NYJ_MIA" }, id),
          ],
          "tool_use",
        ),
      }) as Anthropic.Message;
    const { c, answer } = ask([reply("a"), reply("b"), say("Not available.")]);
    await answer;
    const turns = (c.calls[2]?.messages ?? []).filter((m) => m.role === "assistant");
    assert.deepEqual(turns[0]?.content, reply("a").content);
    assert.deepEqual(turns[1]?.content, reply("b").content);
  });
});

void describe("one operator request", () => {
  void it("its 240 seconds are counted from when it came in, and end well inside the function's limit", async () => {
    assert.equal(TURN_TIMEOUT_MS, 240_000);
    const limits = [
      ...readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8").matchAll(
        /"maxDuration": (\d+)/g,
      ),
    ].map((m) => Number(m[1]) * 1_000);
    assert.ok(limits.length > 0);
    for (const l of limits) assert.ok(TURN_TIMEOUT_MS + MODEL_GRACE_MS + 45_000 <= l);

    const down = {
      insert: () => {
        throw new Error("down");
      },
    } as never;
    const turn = operatorTurn(down, { create: () => Promise.resolve(say("Which game?")) });
    await new Promise((r) => setTimeout(r, 60));
    const spy = mock.method(globalThis, "setTimeout");
    try {
      await turn.loop({ message: "hi", turns: [], historyTurns: 5, focus: NONE, ctx });
      const waits = spy.mock.calls.map((c) => Number(c.arguments[1])).filter((ms) => ms > 100_000);
      // The model call's own limit, and the loop's a little after it.
      assert.equal(waits.length, 2, String(waits));
      const least = Math.min(...waits);
      assert.ok(least <= 240_000 - 55 && least > 230_000, String(least));
    } finally {
      spy.mock.restore();
    }
  });

  void it("offers the portfolio tools only while their own switch is on, and what they read is shown, not sent (plan B2)", async () => {
    const cfg = env as { PORTFOLIO_INTEL?: string | undefined };
    const was = cfg.PORTFOLIO_INTEL;
    const run = async (setting: string | undefined) => {
      cfg.PORTFOLIO_INTEL = setting;
      const seen: { tools: string[]; body: string }[] = [];
      let reads = 0;
      const down = {
        insert: () => {
          throw new Error("down");
        },
      } as never;
      // the tools' own database, apart from the usage records'
      const counted = new Proxy(
        {},
        {
          get: () => {
            reads += 1;
            throw new Error("no database here");
          },
        },
      ) as never;
      const steps = [
        msg([toolUse("portfolio_joint_risk", {}, "a")], "tool_use"),
        say("The paper figures are on your screen."),
      ];
      const turn = operatorTurn(down, {
        create: (p) => {
          seen.push({
            tools: (p.tools ?? []).map((t) => ("name" in t ? t.name : "")),
            body: JSON.stringify(p.messages),
          });
          return Promise.resolve(steps.shift() ?? say("The paper figures are on your screen."));
        },
      });
      const answer = await turn.loop({
        message: "How bad can the week get?",
        turns: [],
        historyTurns: 5,
        focus: NONE,
        ctx: { ...ctx, db: counted },
      });
      return { seen, reads, sources: answer.sources, withheld: answer.checks.withheld };
    };
    try {
      const off = await run(undefined);
      assert.deepEqual(off.seen[0]?.tools, ["find_contract", ...TOOLS.map((t) => t.name)]);
      const on = await run("operator");
      assert.deepEqual(on.seen[0]?.tools, [
        "find_contract",
        ...TOOLS.map((t) => t.name),
        "portfolio_change",
        "portfolio_joint_risk",
      ]);
      assert.equal(on.seen.length, 2);
      assert.ok(on.reads > 0, "it is read for the operator's screen");
      assert.equal(on.sources[0]?.tool, "portfolio_joint_risk");
      assert.equal(on.withheld?.[0]?.tool, "portfolio_joint_risk");
      const body = on.seen[1]?.body ?? "";
      assert.match(body, /own_fields_only/);
      // the reason of the failure is the operator's; the model learns that it failed
      assert.doesNotMatch(body, /\$\s?\d|Usd\\?"|no database here/);
    } finally {
      cfg.PORTFOLIO_INTEL = was;
    }
  });

  void it("has a time limit, and a failure after the answer still names what was done", async () => {
    const signals: unknown[] = [];
    const steps = [
      msg([toolUse("open_decision", { gameId: "2026_12_NYJ_MIA" }, "a")], "tool_use"),
      say("Not available."),
    ];
    const down = {
      insert: () => {
        throw new Error("down");
      },
    } as never;
    const turn = operatorTurn(down, {
      create: (_p, options) => {
        signals.push(options?.signal);
        return Promise.resolve(steps.shift() ?? say("Not available."));
      },
    });
    assert.equal(turn.failureNotice(), null);
    const a = await turn.loop({
      message: "Open one",
      turns: [],
      historyTurns: 5,
      focus: NONE,
      ctx: { ...ctx, db: down },
    });
    assert.ok(signals.length === 2 && signals.every((s) => s instanceof AbortSignal));
    const line = /Actions in this request: decision \(R1\): reported an error/;
    assert.match(a.text, line);
    assert.doesNotMatch(String(turn.notice()), line, "the answer already holds it");
    // The conversation could not be stored: the answer is lost, what was done is not.
    assert.match(String(turn.failureNotice()), line);
    assert.match(String(turn.failureNotice()), /may not have been recorded/);
  });
});

void describe("the time of a whole turn", () => {
  const LINK = "/ops/preview?id=pv-1";
  const preview = msg([toolUse("create_preview", { contractId: "c-1", size: 5 }, "a")], "tool_use");
  const go = (
    create: (n: number, signal: AbortSignal | undefined) => Promise<Anthropic.Message>,
    tools: AssistantTool[],
    ms: number,
  ) => {
    let n = 0;
    const usage = memoryRecorder({ surface: "ops_assistant" });
    const model = assistantModel(
      { create: (_p, options) => create(n++, options?.signal) },
      usage.recorder,
    );
    const answer = converseOnNewLoop("x", { history: [], focus: NONE }, NONE, tools, ctx, {
      model,
      authorizeAction: operatorApprovals(),
      turnTimeoutMs: ms,
    });
    return { usage, answer };
  };
  const made = fakes(() => Promise.resolve({ confirmIn: LINK }));

  void it("a model that does not answer: the call is aborted and recorded, what was done is reported", async () => {
    let aborted = false;
    const { usage, answer } = go(
      (n, signal) => {
        if (n === 0) return Promise.resolve(preview);
        signal?.addEventListener("abort", () => (aborted = true));
        return new Promise(() => undefined);
      },
      made,
      150,
    );
    const from = performance.now();
    const a = await answer;
    assert.ok(performance.now() - from < 150 + MODEL_GRACE_MS);
    assert.ok(aborted);
    assert.equal(a.mode, "table");
    assert.match(a.text, /^This request ran out of time\./);
    assert.ok(a.text.includes(`done, open ${LINK}`));
    assert.deepEqual(a.checks.rules, ["the turn ran out of time"]);
    assert.deepEqual(
      usage.rows.map((r) => [r.outcome, r.failureKind]),
      [
        ["ok", null],
        ["failed", "outage"],
      ],
    );
  });

  void it("a model that ignores its limit is left behind 3 seconds after it", async () => {
    assert.equal(MODEL_GRACE_MS, 3_000);
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      let end: string | null = null;
      const turn = runTurn({
        model: { complete: () => new Promise(() => undefined) },
        tools: [],
        system: "s",
        message: "x",
        turnTimeoutMs: 1_000,
      }).then((r) => (end = r.end));
      const settle = () => new Promise((r) => setImmediate(r));
      await settle();
      mock.timers.tick(3_900);
      await settle();
      assert.equal(end, null);
      mock.timers.tick(100);
      await turn;
      assert.equal(end, "time_limit");
    } finally {
      mock.timers.reset();
    }
  });

  void it("a tool is held to the time left, and nothing more is started after it", async () => {
    let asked = 0;
    let ran = 0;
    // Ends only once the turn has: held to the tool's own 120 seconds, this would wait for them.
    let release: (v: unknown) => void = () => undefined;
    const stuck = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const two = msg(
      [
        toolUse("costs", { contractId: "c-1", size: 1 }, "a"),
        toolUse("create_preview", { contractId: "c-1", size: 5 }, "b"),
      ],
      "tool_use",
    );
    const tools = fakes(() => {
      ran += 1;
      return stuck;
    });
    const { answer } = go(() => ((asked += 1), Promise.resolve(two)), tools, 80);
    const a = await answer;
    release({});
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([asked, ran], [1, 1]);
    assert.equal(a.sources.length, 1);
    assert.doesNotMatch(a.text, /Actions in this request/);
  });

  void it("no time at all, or a limit that is not a number: nothing is asked", async () => {
    for (const ms of [0, -1, NaN]) {
      let asked = 0;
      const { answer } = go(() => ((asked += 1), Promise.resolve(preview)), made, ms);
      assert.match((await answer).text, /ran out of time.*No tool returned any data/);
      assert.equal(asked, 0);
    }
  });
});

void describe("a provider failure, from the real client", () => {
  const real = (reply: NonNullable<typeof fetch>, timeout = 1_000) => {
    const sdk = new Anthropic({ apiKey: "test-key", maxRetries: 0, timeout, fetch: reply });
    return assistantModel(
      { create: (p, options) => sdk.messages.create(p, options) },
      memoryRecorder({ surface: "ops_assistant" }).recorder,
    );
  };
  const request = { system: "s", messages: [], tools: [], maxOutputTokens: 1 };
  void it("status, code and request id are kept for the log, and no text of the provider's", async () => {
    const cases = [
      [400, "invalid_request_error", "invalid_request"],
      [401, "authentication_error", "auth"],
      [429, "rate_limit_error", "rate_limited"],
      [529, "overloaded_error", "outage"],
    ] as const;
    for (const [status, type, kind] of cases) {
      const r = await real(() =>
        Promise.resolve(
          new Response(JSON.stringify({ type: "error", error: { type, message: SECRET } }), {
            status,
            headers: { "content-type": "application/json", "request-id": "req_011Synthetic" },
          }),
        ),
      ).complete(request);
      assert.ok(!r.ok);
      assert.equal(r.code, `provider_${kind}`);
      assert.deepEqual(r.attempts[0]?.diagnostic, {
        name: "Error",
        status,
        code: type,
        requestId: "req_011Synthetic",
      });
      assert.ok(!JSON.stringify(r).includes(SECRET));
    }
  });

  void it("no answer in time, or no connection, is an outage", async () => {
    // As fetch does: it answers an abort, and nothing else here.
    const silent = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    const slow = await real(silent, 20).complete(request);
    const down = await real(() => Promise.reject(new TypeError(SECRET))).complete(request);
    for (const [r, name] of [
      [slow, "ConnectionTimeout"],
      [down, "ConnectionError"],
    ] as const) {
      assert.ok(!r.ok);
      assert.equal(r.code, "provider_outage");
      assert.equal(r.attempts[0]?.diagnostic?.name, name);
      assert.ok(!JSON.stringify(r).includes(SECRET));
    }
  });

  void it("the log line of a failed turn: each attempt, with what the model was not given", async () => {
    const warn = mock.method(logger, "warn", () => undefined);
    try {
      let n = 0;
      const model = assistantModel(
        {
          create: () =>
            n++ === 0
              ? Promise.resolve(
                  msg([toolUse("create_preview", { contractId: "c-1", size: 5 }, "a")], "tool_use"),
                )
              : Promise.reject(Object.assign(new Error(SECRET), { status: 529 })),
        },
        memoryRecorder({ surface: "ops_assistant" }).recorder,
      );
      await assert.rejects(
        converseOnNewLoop("x", { history: [], focus: NONE }, NONE, fakes(), ctx, {
          model,
          authorizeAction: operatorApprovals(),
        }),
      );
      const line = warn.mock.calls.at(-1)?.arguments[0] as {
        attempts: { outcome: string; withheld: number; diagnostic?: { status: number } }[];
      };
      // The model was given a view, which the gate passes; what it held back is the turn's own evidence.
      assert.deepEqual(
        line.attempts.map((a) => [a.outcome, a.withheld, a.diagnostic?.status]),
        [
          ["sent", 0, undefined],
          ["failed", 0, 529],
        ],
      );
      assert.ok(!JSON.stringify(line).includes(SECRET));
    } finally {
      warn.mock.restore();
    }
  });

  void it("a request id that is not one is left out", () => {
    for (const requestID of ["a b", "req_", SECRET, 7])
      assert.ok(!("requestId" in diagnosticOf({ requestID })));
  });
});

void describe("time limits", () => {
  void it("a call that waited past its time does not start; an action is not to be repeated", async () => {
    const started: string[] = [];
    const tools = fakes(async (input) => {
      started.push(JSON.stringify(input));
      await new Promise((r) => setTimeout(r, 60));
      return { ok: true };
    });
    // Two turns at once share the lane: the second's call waits behind the first's.
    const one = ask(
      [msg([toolUse("costs", { contractId: "c-1", size: 1 })], "tool_use"), say("ok")],
      {
        tools,
      },
    );
    const two = ask(
      [msg([toolUse("create_preview", { contractId: "c-2", size: 1 })], "tool_use"), say("ok")],
      { tools, ms: 20 },
    );
    const [, b] = await Promise.all([one.answer, two.answer]);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(started.length, 1, "the action did not run after the turn had gone on");
    assert.match(JSON.stringify(b.sources), /do not repeat it/);
  });

  void it("a tool that never ends does not stop the calls after it for good", async () => {
    const stuck = fakes(() => new Promise(() => undefined));
    const c = msg([toolUse("costs", { contractId: "c-1", size: 1 })], "tool_use");
    await ask([c, say("ok")], { tools: stuck, ms: 20 }).answer;
    const after = await ask([c, say("ok")], { ms: 1_000 }).answer;
    assert.ok(JSON.stringify(after.sources).includes(SECRET));
  });
});

void describe("usage records", () => {
  const noLog = (line: string) => {
    throw new Error(line);
  };
  void it("one per model call, under the surface the caller names, priced, without content", async () => {
    const { usage, answer } = ask([
      billed(msg([toolUse("costs", { contractId: "c-1", size: 1 })], "tool_use")),
      billed(say("It is 70%.")),
      billed(msg([], "refusal")),
    ]);
    await answer;
    assert.deepEqual(
      usage.rows.map((r) => [r.surface, r.model, r.outcome, r.usageStatus]),
      [
        ["ops_assistant", ASSISTANT_MODEL, "ok", "reported"],
        ["ops_assistant", ASSISTANT_MODEL, "ok", "reported"],
        ["ops_assistant", ASSISTANT_MODEL, "refused", "reported"],
      ],
    );
    // 1000 × $4 + 100 × $20 + 500 × $0.20 + 200 × $5, per million.
    assert.equal(usage.rows[0]?.costUsd, "0.007100000000");
    assert.equal(new Set(usage.rows.map((r) => r.requestId)).size, 1);
    assert.ok(!JSON.stringify(usage.rows).includes(SECRET));
  });

  void it("a failed call is recorded too; a request refused before the model leaves none", async () => {
    const usage = memoryRecorder({ surface: "ops_assistant" });
    const model = assistantModel(
      { create: () => Promise.reject(Object.assign(new Error("x"), { status: 529 })) },
      usage.recorder,
    );
    const go = (message: string) =>
      converseOnNewLoop(message, { history: [], focus: NONE }, NONE, fakes(), ctx, { model });
    await assert.rejects(go("What's the call?"), /temporarily unavailable/);
    assert.deepEqual(
      usage.rows.map((r) => [r.outcome, r.failureKind]),
      [["failed", "outage"]],
    );
    assert.equal((await go("Place a live trade for $50")).mode, "refusal");
    assert.equal(usage.rows.length, 1);
  });

  void it("a dated model name is unpriced, and the answer is still given", async () => {
    const { usage, answer } = ask([billed(say("Which game?"), `${ASSISTANT_MODEL}-20260901`)]);
    assert.equal((await answer).mode, "model");
    assert.equal(usage.rows[0]?.costUsd, null);
  });

  void it("an evaluation is booked as one, on the same loop", async () => {
    const rows: UsageRow[] = [];
    const c = scripted([billed(say("Which game?"))]);
    const history = [
      { role: "user" as const, text: "score?" },
      { role: "assistant" as const, text: SECRET },
    ];
    const a = await evalAnswer((r) => rows.push(r), noLog)(
      "and now?",
      history,
      NONE,
      c,
      fakes(),
      ctx,
    );
    assert.equal(a.mode, "model");
    assert.deepEqual(
      rows.map((r) => r.surface),
      ["eval"],
    );
    assert.ok(!JSON.stringify(c.calls).includes(SECRET), "a stored answer's tools are not known");
  });
});

// ── The real adapter, over a stub of the Messages API ───────────────────

/** What the stub received, back in neutral form. */
const neutralOf = (p: Anthropic.MessageCreateParamsNonStreaming): ModelRequest => ({
  system: (p.system as { text: string }[])[0]?.text ?? "",
  messages: p.messages as ModelRequest["messages"],
  tools: (p.tools as Anthropic.Tool[]).map((t) => ({
    name: t.name,
    description: t.description ?? "",
    inputSchema: t.input_schema,
  })),
  maxOutputTokens: p.max_tokens,
});
const RAW = {
  billing_exhausted: {
    status: 400,
    error: {
      error: {
        type: "invalid_request_error",
        message: "Your credit balance is too low (synthetic account acct-000)",
      },
    },
  },
  rate_limited: { status: 429, detail: "synthetic org-000" },
  outage: { status: 529, detail: "synthetic org-000" },
};
function stub(b: Behaviour) {
  const received: ModelRequest[] = [];
  const call = (c: { name: string; input: Record<string, unknown> }, id: string) =>
    toolUse(c.name, structuredClone(c.input), id);
  const replyTo = (n: number): Anthropic.Message => {
    if (b.kind === "tool_then_reply" && n === 0) return msg([call(b.call, "toolu_1")], "tool_use");
    if (b.kind === "two_rounds" && n < 2)
      return msg(
        n === 0
          ? b.first.map((c, i) => call(c, `toolu_1${String(i)}`))
          : [call(b.second, "toolu_2")],
        "tool_use",
      );
    if (b.kind === "stop") return msg([text(b.text)], b.stop);
    return say(b.kind === "fail" ? "" : b.text);
  };
  const provider = assistantProvider({
    create: (p) => {
      received.push(structuredClone(neutralOf(p)));
      return b.kind === "fail"
        ? Promise.reject(Object.assign(new Error("raw"), RAW[b.failure]))
        : Promise.resolve(replyTo(received.length - 1));
    },
  });
  return { provider, received: () => received };
}
void describe("the Anthropic adapter passes the conformance kit", () => {
  for (const check of conformanceChecks({ name: "anthropic", make: stub }))
    void it(check.name, () => check.run());

  void it("an unreadable reply is a failure, with the tokens it was billed for", async () => {
    const usage = memoryRecorder({ surface: "ops_assistant" });
    const model = assistantModel(
      { create: () => Promise.resolve({ ...billed(say("x")), content: null } as never) },
      usage.recorder,
    );
    const r = await model.complete({ system: "s", messages: [], tools: [], maxOutputTokens: 1 });
    assert.equal(r.ok, false);
    assert.deepEqual(
      usage.rows.map((x) => [x.outcome, x.inputTokens, x.costUsd]),
      [["failed", 1_000, "0.007100000000"]],
    );
  });

  void it("a reply that filled the context window is cut off, not an answer", async () => {
    const full = msg([text("Half an ans")], "model_context_window_exceeded" as never);
    const { answer } = ask([full]);
    assert.equal((await answer).mode, "table");
  });

  void it("a cache count the reply does not split is left out, not guessed", async () => {
    const at = async (u: object) => {
      const reply = { ...say("x"), usage: { ...USAGE, cache_creation: null, ...u } } as never;
      const p = assistantProvider({ create: () => Promise.resolve(reply) });
      return (await p.complete({ system: "", messages: [], tools: [], maxOutputTokens: 1 })).usage;
    };
    assert.ok(!("cacheWrite5mTokens" in (await at({}))));
    assert.equal((await at({ cache_creation_input_tokens: 0 })).cacheWrite5mTokens, 0);
  });

  void it("blocks that do not match the reply's own text and calls are refused", async () => {
    const model = asIfCleared(scripted([]));
    const bad = (blocks: ContentBlock[]) =>
      converseOnNewLoop("hi", { history: [], focus: NONE }, NONE, fakes(), ctx, {
        model: {
          complete: async (r) => {
            const x = await model.complete(r);
            return x.ok ? { ...x, response: { ...x.response, text: "Hello.", blocks } } : x;
          },
        },
      });
    await assert.rejects(bad([{ type: "text", text: "Other." }]));
    await assert.rejects(
      bad([
        { type: "text", text: "Hello." },
        { type: "tool_use", id: "t", name: "risk_status", input: {} },
      ]),
    );
  });
});
