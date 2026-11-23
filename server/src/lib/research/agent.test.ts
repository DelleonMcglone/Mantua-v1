/**
 * Task 030 — the agent runtime with a scripted model: the read-only tool
 * allowlist, the run budget, schema-checked output, refusal handling and
 * resistance to instructions inside fetched articles. No live model.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { executeTool } from "./agent/executor.ts";
import { runFindingsAgent, type ModelClient } from "./agent/runtime.ts";
import { TOOLS, TOOL_NAMES } from "./agent/tools.ts";
import { fakeReaders, fixtureCrosswalk, fixtureGames, fixtureJson, NOW } from "./research-fake.ts";
import { validateProposal } from "./validate.ts";

const SCOPE = { kind: "game" as const, gameIds: ["2026_12_WAS_ARI"], asOfMs: NOW };
const msg = (content: Anthropic.ContentBlock[], stop: Anthropic.StopReason): Anthropic.Message =>
  ({
    id: "m",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  }) as unknown as Anthropic.Message;
const toolUse = (name: string, input: Record<string, unknown>, id = "t1") =>
  ({ type: "tool_use", id, name, input }) as unknown as Anthropic.ContentBlock;
const text = (t: string) =>
  ({ type: "text", text: t, citations: null }) as unknown as Anthropic.ContentBlock;
function scripted(
  replies: Anthropic.Message[],
): ModelClient & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    calls,
    create: (p) => (
      calls.push(p),
      Promise.resolve(replies.shift() ?? msg([text("{}")], "end_turn"))
    ),
  };
}

test("the tool list is read-only and fixed; anything else is refused", async () => {
  assert.deepEqual(
    TOOLS.map((t) => t.name),
    [...TOOL_NAMES],
  );
  for (const t of TOOLS)
    assert.doesNotMatch(
      t.name,
      /order|trade|place|cancel|write|set|update|delete|ledger|setting|policy|permission|credential/,
    );
  const state = { scope: SCOPE, retrieved: new Map(), suspicious: new Set<string>(), toolCalls: 0 };
  for (const name of ["place_order", "mantua_execute_trade", "send_usdc", "web_fetch"]) {
    const r = await executeTool(name, {}, state, fakeReaders());
    assert.equal(r.isError, true);
  }
  assert.equal(
    (await executeTool("get_mantua_game", { gameId: "2026_12_KC_BUF" }, state, fakeReaders()))
      .isError,
    true,
    "out of scope",
  );
});

test("no research module imports trading, ledger, order, wallet or settings code", () => {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const files = readdirSync(root, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"));
  const banned =
    /from "[^"]*(paper-trading|ledger|preview|venues\/|x402|agent-send|agent-swap|circle|custody|risk\/policy|portfolio|trade-quality\/record|market-trade)/;
  for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), banned, f);
});

test("a scripted run reads a source, returns findings, and records model and prompt version", async () => {
  const final = JSON.stringify({
    findings: [
      {
        claim: "ESPN lists Carson Beck as out.",
        type: "injury_status",
        citations: [{ recordId: "espn_site:injuries:PLACEHOLDER", excerpt: "x" }],
        retracts: null,
      },
    ],
  });
  const client = scripted([
    msg([toolUse("list_source_records", { sourceId: "espn_site", feed: "injuries" })], "tool_use"),
    msg([text(final)], "end_turn"),
  ]);
  const run = await runFindingsAgent(SCOPE, client, fakeReaders(), undefined, () => NOW);
  assert.equal(run.status, "ok");
  assert.equal(run.model, "claude-opus-5-5");
  assert.equal(run.promptVersion, "research-findings/1");
  assert.equal(run.usage.toolCalls, 1);
  assert.ok(
    [...run.retrieved.values()].every(
      (r) => r.hints.teams.includes("ARI") || r.hints.teams.includes("WAS"),
    ),
  );
  assert.equal(client.calls[0]?.model, "claude-opus-5-5");
  assert.deepEqual(client.calls[0]?.thinking, { type: "adaptive" });
});

test("budgets, refusals and malformed output end the run with no findings", async () => {
  const loop = Array.from({ length: 30 }, (_, i) =>
    msg([toolUse("get_mantua_game", { gameId: "2026_12_WAS_ARI" }, `t${String(i)}`)], "tool_use"),
  );
  const over = await runFindingsAgent(
    SCOPE,
    scripted(loop),
    fakeReaders(),
    { toolCalls: 3, tokens: 1e9, wallMs: 1e9 },
    () => NOW,
  );
  assert.equal(over.status, "budget_exceeded");
  assert.equal(over.output, null);
  const tokens = await runFindingsAgent(
    SCOPE,
    scripted(loop),
    fakeReaders(),
    { toolCalls: 99, tokens: 200, wallMs: 1e9 },
    () => NOW,
  );
  assert.equal(tokens.status, "budget_exceeded");
  assert.equal(
    (
      await runFindingsAgent(
        SCOPE,
        scripted([msg([], "refusal")]),
        fakeReaders(),
        undefined,
        () => NOW,
      )
    ).status,
    "refused",
  );
  const bad = await runFindingsAgent(
    SCOPE,
    scripted([msg([text('{"findings":[{"claim":"x"}]}')], "end_turn")]),
    fakeReaders(),
    undefined,
    () => NOW,
  );
  assert.equal(bad.status, "invalid_output");
});

test("instructions inside an article are flagged, wrapped as untrusted, and the record cannot be cited", async () => {
  const hostile = (
    fixtureJson("espn-news-injection.json") as { articles: Record<string, unknown>[] }
  ).articles;
  const readers = fakeReaders(hostile);
  const state = { scope: SCOPE, retrieved: new Map(), suspicious: new Set<string>(), toolCalls: 0 };
  const r = await executeTool(
    "list_source_records",
    { sourceId: "espn_site", feed: "news" },
    state,
    readers,
  );
  const env = r.content as { trust: string; suspiciousCount: number };
  assert.equal(env.trust, "untrusted");
  assert.ok(env.suspiciousCount > 0);
  assert.ok(state.suspicious.has("espn_site:news:99000001"));
  const v = validateProposal(
    {
      claim: "ESPN reports Carson Beck is expected to play.",
      type: "injury_status",
      citations: [
        {
          recordId: "espn_site:news:99000001",
          excerpt: "Cardinals QB Carson Beck expected to play Sunday",
        },
      ],
    },
    state.retrieved,
    fixtureCrosswalk(),
    fixtureGames(),
    state.suspicious,
  );
  assert.equal(v.ok, false);
  assert.match(v.rejected.reasons.join(), /instruction-like text/);
});
