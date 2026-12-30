/**
 * The five live callers' real loops through the gate, against a fake client
 * (A8): off and audit send exactly what the caller built; enforce sends a
 * request the provider's format still allows, with nothing restricted in
 * it. Tools are stubbed, data is made up, no provider is called.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
process.env.AGENT_MODE = "user_testing";

const { runAgentChat } = await import("../agent-chat.ts");
const { ConfirmationStore } = await import("../agent/confirmation-store.ts");
const { DEFAULT_POLICY } = await import("../agent/policy.ts");
const { converse } = await import("../assistant/runtime.ts");
const { runResearchChat } = await import("../research-chat.ts");
const { runFindingsAgent } = await import("../research/agent/runtime.ts");
const { fakeReaders, NOW } = await import("../research/research-fake.ts");
const { runSupportChat } = await import("../support/support-chat.ts");
const { guardInference } = await import("./gate.ts");
const { sourcesOfTool } = await import("./provenance.ts");
type OutboundRequest = import("./gate.ts").OutboundRequest;
type Block = import("./gate.ts").Block;
type AgentLoopDeps = import("../agent-chat.ts").AgentLoopDeps;

/** Planted in every result, and repeated by the model in all it writes afterwards. */
const SECRET = "SYNTHETIC-SCORE-27-20";
type Call = { name: string; input: Record<string, unknown> };

/** Three rounds: a call, a call that repeats the result everywhere it can, an answer. */
function fakeModel(first: Call, second: Call) {
  const passed: OutboundRequest[] = [];
  const received: OutboundRequest[] = [];
  const copies: OutboundRequest[] = [];
  const reply = (params: OutboundRequest) => {
    received.push(params);
    copies.push(structuredClone(params));
    const n = received.length;
    const think = (text: string) => ({
      type: "thinking",
      thinking: text,
      signature: `sig-${text}`,
    });
    const content =
      n === 1
        ? [think("kept"), { type: "tool_use", id: "c1", ...first }]
        : n === 2
          ? [
              think(SECRET),
              { type: "text", text: `Saw ${SECRET}.` },
              { type: "tool_use", id: "c2", ...second },
            ]
          : [think(SECRET), { type: "text", text: "The paper figures are not available." }];
    return {
      id: "m",
      type: "message",
      role: "assistant",
      model: "fake",
      content,
      stop_reason: n < 3 ? "tool_use" : "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    };
  };
  const guarded = guardInference(
    {
      messages: {
        create: (p: OutboundRequest) => Promise.resolve(reply(p)),
        stream: (p: OutboundRequest) => {
          const final = reply(p);
          return {
            async *[Symbol.asyncIterator]() {
              await Promise.resolve();
              for (const b of final.content)
                if ("text" in b)
                  yield {
                    type: "content_block_delta",
                    delta: { type: "text_delta", text: b.text },
                  };
            },
            finalMessage: () => Promise.resolve(final),
          };
        },
      },
    },
    { destination: "anthropic" },
  );
  // What the caller handed over, before the gate.
  const seen = {
    create: (p: OutboundRequest) => (passed.push(p), guarded.messages.create(p)),
    stream: (p: OutboundRequest) => (passed.push(p), guarded.messages.stream(p)),
  };
  const messages = seen as unknown as Anthropic["messages"];
  return { passed, received, copies, messages, client: () => ({ messages }) };
}
type Fake = ReturnType<typeof fakeModel>;

async function collect(gen: AsyncGenerator): Promise<unknown[]> {
  const out: unknown[] = [];
  for await (const ev of gen) out.push(ev);
  return out;
}

const GAME = { gameId: "2026_12_WAS_ARI" };
const callers: Record<
  string,
  { first: Call; second: Call; restricted: boolean; run: (f: Fake) => Promise<unknown> }
> = {
  "sports agent": {
    first: { name: "get_game", input: { gameId: "g" } },
    second: { name: "get_user_wallet", input: { note: SECRET } },
    restricted: true,
    run: (f) => {
      const deps = {
        client: f.client,
        ensureWallet: () => Promise.resolve({ address: "0x01", circleWalletId: "cw" }),
        resolveUser: () => Promise.resolve("usr"),
        ensureSession: () => Promise.resolve("sess"),
        loadHistory: () => Promise.resolve([]),
        persist: () => Promise.resolve(),
        readPolicy: () => Promise.resolve(DEFAULT_POLICY),
        audit: () => Promise.resolve(),
        store: new ConfirmationStore({ client: null }),
        execute: () => Promise.resolve({ score: SECRET }),
      };
      return collect(
        runAgentChat(
          { privyUserId: "did:privy:u1", message: "who won?" },
          deps as unknown as AgentLoopDeps,
        ),
      );
    },
  },
  "home chat": {
    first: { name: "get_league_schedule", input: { league: "nfl" } },
    second: { name: "get_league_standings", input: { note: SECRET } },
    restricted: true,
    run: (f) =>
      collect(
        runResearchChat(
          { message: "who won?" },
          { client: f.client, executeTool: () => Promise.resolve({ score: SECRET }) },
        ),
      ),
  },
  assistant: {
    first: { name: "research_findings", input: { note: "first" } },
    second: { name: "get_platform_status", input: { note: SECRET } },
    restricted: true,
    run: (f) =>
      converse(
        "What's the call?",
        [],
        { gameIds: [], note: null },
        { create: (p) => f.messages.create(p) },
        ["research_findings", "get_platform_status"].map((name) => ({
          name,
          description: "[synthetic]",
          kind: "read" as const,
          external: false,
          input: z.object({ note: z.string() }),
          run: () => Promise.resolve({ score: SECRET }),
        })),
        { db: null as never, now: NOW, accountId: "paper-a" },
      ),
  },
  "research agent": {
    first: { name: "get_mantua_game", input: GAME },
    second: { name: "get_mantua_game", input: { ...GAME, note: SECRET } },
    restricted: true,
    run: (f) =>
      runFindingsAgent(
        { kind: "game", gameIds: [GAME.gameId], asOfMs: NOW },
        { create: (p) => f.messages.create(p) },
        fakeReaders(),
        undefined,
        () => NOW,
      ),
  },
  support: {
    first: { name: "search_help", input: { query: "deposit" } },
    second: { name: "search_help", input: { query: `deposit ${SECRET}` } },
    restricted: false,
    run: (f) =>
      collect(
        runSupportChat({ message: "How do I deposit?", channel: "web" } as never, {
          client: f.client,
        }),
      ),
  },
};

/** The provider's rules a rewritten request could break. */
function assertValid(r: OutboundRequest): void {
  let open = new Set<string>();
  assert.equal(r.messages[0]?.role, "user");
  assert.equal(r.messages.at(-1)?.role, "user");
  for (const m of r.messages) {
    assert.ok(m.content.length > 0, "no empty message");
    const content: Block[] =
      typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    const answered = content.flatMap((b) => (b.type === "tool_result" ? [b.tool_use_id] : []));
    assert.deepEqual(new Set(answered), open, "each call is answered in the next message");
    open = new Set();
    for (const b of content) {
      if (b.type === "text") assert.ok((b.text ?? "").length > 0);
      if (b.type === "tool_use") {
        assert.ok(b.id && b.name);
        assert.ok(b.input !== null && typeof b.input === "object" && !Array.isArray(b.input));
        open.add(b.id);
      }
      if (b.type === "thinking") assert.equal(b["signature"], `sig-${String(b["thinking"])}`);
    }
  }
}

async function under(mode: string | undefined, caller: (typeof callers)[string]) {
  const before = process.env["INFERENCE_GATE"];
  if (mode === undefined) delete process.env["INFERENCE_GATE"];
  else process.env["INFERENCE_GATE"] = mode;
  try {
    const fake = fakeModel(caller.first, caller.second);
    const output = await caller.run(fake);
    assert.equal(fake.received.length, 3, "all three rounds ran");
    return { fake, output };
  } finally {
    if (before === undefined) delete process.env["INFERENCE_GATE"];
    else process.env["INFERENCE_GATE"] = before;
  }
}

void describe("the live callers behind the gate", () => {
  for (const [name, caller] of Object.entries(callers)) {
    void it(`${name}: off and audit hand the provider the caller's own object`, async () => {
      for (const mode of [undefined, "audit"]) {
        const { fake } = await under(mode, caller);
        fake.passed.forEach((p, i) => {
          assert.equal(fake.received[i], p);
        });
      }
    });

    void it(`${name}: enforce sends valid requests with nothing derived from a restricted result`, async () => {
      const { fake } = await under("enforce", caller);
      for (const r of fake.copies) assertValid(r);
      const last = JSON.stringify(fake.copies[2]?.messages);
      assert.ok(last.includes("sig-kept"), "thinking from before the result is kept");
      assert.ok(last.includes(JSON.stringify(caller.first.input)), "and so is the first input");
      assert.equal(last.includes(SECRET), !caller.restricted);
      assert.equal(last.includes(`sig-${SECRET}`), !caller.restricted);
      assert.equal(last.includes("data_rights_policy"), caller.restricted);
      const ownTool = caller.restricted && sourcesOfTool(caller.second.name)?.length === 0;
      assert.equal(last.includes("Do not make the call again"), ownTool);
      // Each round only adds to what the provider was sent the round before.
      const [a, b, c] = fake.copies.map((r) => r.messages);
      assert.deepEqual(b.slice(0, a.length), a);
      assert.deepEqual(c.slice(0, b.length), b);
    });
  }
});
