/**
 * B4 — the assistant's new loop on its real path: the rights gate
 * enforcing, one usage record per model call, single-use approvals, time
 * limits, and what of the conversation the model is told. Scripted model,
 * made-up results, no provider and no database.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { conformanceChecks } = await import("../agent-infra/conformance.ts");
const { memoryRecorder } = await import("../agent-infra/usage-fake.ts");
const { deniedSources, WITHHELD_RESULT, WITHHELD_TEXT } = await import("../inference-gate/gate.ts");
const { msg, scripted, text, toolUse } = await import("../research/agent-fake.ts");
const { evalAnswer } = await import("./eval-new-loop.ts");
const { assistantProvider } = await import("./model-provider.ts");
const { assistantModel, converseOnNewLoop, operatorApprovals, toldOf } =
  await import("./new-loop.ts");
const { asIfCleared } = await import("./new-loop-fake.ts");
const { ASSISTANT_MODEL } = await import("./prompt.ts");
const { ACTION_TOOL_NAMES, TOOLS } = await import("./tools.ts");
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
  over: { tools?: AssistantTool[]; approve?: boolean; message?: string; ms?: number } = {},
) => {
  const c = scripted(steps);
  const usage = memoryRecorder({ surface: "ops_assistant" });
  const answer = converseOnNewLoop(
    over.message ?? "What's the call?",
    { history: [], focus: NONE },
    NONE,
    over.tools ?? fakes(),
    ctx,
    {
      model: assistantModel(c, usage.recorder),
      ...(over.approve === false ? {} : { authorizeAction: operatorApprovals() }),
      ...(over.ms === undefined ? {} : { toolTimeoutMs: over.ms }),
    },
  );
  return { c, usage, answer };
};

void describe("behind the rights gate", () => {
  void it("today every tool but risk_status is withheld from the model", () => {
    assert.deepEqual(
      TOOLS.filter((t) => deniedSources(t.name, "anthropic").length === 0).map((t) => t.name),
      ["risk_status"],
    );
  });

  void it("a withheld result: the model reads the notice, the operator keeps the source", async () => {
    const { c, answer } = ask([
      msg([toolUse("assess_contract", { contractId: "c-1" })], "tool_use"),
      say("That information is not available right now."),
    ]);
    const a = await answer;
    assert.equal(a.mode, "model", "an answer that says so asks for no call and no uncertainty");
    assert.ok(!JSON.stringify(c.calls).includes(SECRET));
    assert.ok(JSON.stringify(c.calls[1]?.messages).includes(JSON.stringify(WITHHELD_RESULT)));
    assert.ok(JSON.stringify(a.sources).includes(SECRET));
  });

  void it("what the model was not given supports nothing it says, and no reason quotes it", async () => {
    const guess = say("Mantua's call is Wait: net EV $0.42, interval −$0.10 to $0.95.");
    const { c, answer } = ask([
      msg([toolUse("assess_contract", { contractId: "c-1" })], "tool_use"),
      guess,
      guess,
    ]);
    const a = await answer;
    assert.equal(a.mode, "table");
    assert.ok(a.text.includes(SECRET), "the operator sees the data itself, as today");
    const rewrite = JSON.stringify(c.calls[2]?.messages.at(-1)?.content);
    assert.match(rewrite, /thing\(s\) in it could not be checked/);
    assert.doesNotMatch(rewrite, /0\.42|Wait/);
  });

  void it("Mantua's own records pass, until a restricted result comes before them", async () => {
    const own = msg([toolUse("risk_status", {}, "a")], "tool_use");
    const first = ask([own, say("Your paper risk status holds a call of Wait.")]);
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
        turn("risk?", "Paper risk is fine.", ["risk_status"]),
        turn("score?", SECRET, ["compare_game"]),
        turn("again?", `As I said, ${SECRET}`, []),
      ],
      10,
      focus,
      "and now?",
    );
    assert.deepEqual(
      told.history.filter((h) => h.role === "assistant").map((h) => h.text),
      ["Hi.", "Paper risk is fine.", WITHHELD_TEXT, WITHHELD_TEXT],
    );
    assert.deepEqual(told.focus, NONE);
  });

  void it("also when the restricted answer is older than the turns told, or its tools are not known", () => {
    const old = turn("score?", SECRET, ["compare_game"]);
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

  void it("a game in focus is told when the conversation is clean, or the user typed it", () => {
    assert.deepEqual(toldOf([turn("hi", "Hi.", [])], 5, focus, "x").focus, focus);
    const old = turn(`Compare ${GAME}`, SECRET, ["compare_game"]);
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
    assert.equal(approve({ tool: "place_live", input: {} }), false);
    for (const tool of ACTION_TOOL_NAMES) {
      assert.equal(approve({ tool, input: { a: 1 } }), true);
      assert.equal(approve({ tool, input: { a: 1 } }), false, `${tool}: spent`);
      assert.equal(approve({ tool, input: { a: 2 } }), true);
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
