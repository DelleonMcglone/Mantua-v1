/**
 * Task 032 — a turn's tool use is bounded (correction 2026-11-24): tool
 * calls never run side by side, within a turn or across turns, so a read
 * of the whole venue is held once; calls asked together get their own
 * result ids and count against the limit; a model that keeps calling
 * tools is cut off; an oversized result is not sent or kept.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { msg, scripted, text, toolUse } from "../research/agent-fake.ts";
import { errorText, MAX_RESULT_CHARS, MAX_TOOL_CALLS } from "./execute.ts";
import type { AssistantTool } from "./registry.ts";
import { MAX_ROUNDS } from "./request.ts";
import { converse } from "./runtime.ts";

const ctx = { db: null as unknown as DB, now: 0, accountId: "paper-a" };
const FOCUS = { gameIds: [], note: null };

/** A read that takes a while and records how many of its kind run at once. */
function heavyRead(name = "assess_contract") {
  const seen = { now: 0, max: 0, order: [] as string[] };
  const tool: AssistantTool<{ contractId: string }> = {
    name,
    description: "a contract's call, read from the whole venue's week",
    kind: "read",
    external: false,
    input: z.object({ contractId: z.string() }).strict(),
    run: async ({ contractId }) => {
      seen.now += 1;
      seen.max = Math.max(seen.max, seen.now);
      await new Promise((r) => setTimeout(r, 5));
      seen.order.push(contractId);
      seen.now -= 1;
      return { contractId, call: "Pass" };
    },
  };
  return { tool, seen };
}
const many = (n: number) =>
  msg(
    Array.from({ length: n }, (_, i) =>
      toolUse("assess_contract", { contractId: `c${String(i)}` }, `t${String(i)}`),
    ),
    "tool_use",
  );
const done = msg([text("Mantua's call is Pass.")], "end_turn");

test("tool calls asked together run one at a time, in order, each with its own result id", async () => {
  const { tool, seen } = heavyRead();
  const a = await converse("calls?", [], FOCUS, scripted([many(3), done]), [tool], ctx);
  assert.equal(seen.max, 1, "two venue-wide reads were held at once");
  assert.deepEqual(seen.order, ["c0", "c1", "c2"]);
  assert.deepEqual(
    a.sources.map((s) => s.resultId),
    ["R1", "R2", "R3"],
  );
});

test("two turns at once never run their tools side by side", async () => {
  const { tool, seen } = heavyRead();
  await Promise.all([
    converse("a?", [], FOCUS, scripted([many(2), done]), [tool], ctx),
    converse("b?", [], FOCUS, scripted([many(2), done]), [tool], ctx),
  ]);
  assert.equal(seen.max, 1);
});

test("calls asked together count against the tool-call limit", async () => {
  const { tool } = heavyRead();
  const a = await converse(
    "all?",
    [],
    FOCUS,
    scripted([many(MAX_TOOL_CALLS + 4), done]),
    [tool],
    ctx,
  );
  assert.equal(a.sources.length, MAX_TOOL_CALLS);
});

test("a model that keeps calling tools gets no tools past the limit, and the turn ends", async () => {
  const { tool } = heavyRead();
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  let i = 0;
  const endless = {
    create: (p: Anthropic.MessageCreateParamsNonStreaming) => {
      calls.push(p);
      i += 1;
      return Promise.resolve(
        msg(
          [toolUse("assess_contract", { contractId: `c${String(i)}` }, `t${String(i)}`)],
          "tool_use",
        ),
      );
    },
  };
  const a = await converse("loop?", [], FOCUS, endless, [tool], ctx);
  assert.equal(a.mode, "table");
  assert.equal(calls.length, MAX_ROUNDS);
  assert.equal(a.sources.length, MAX_TOOL_CALLS);
  assert.deepEqual(calls.at(-1)?.tool_choice, { type: "none" });
  assert.deepEqual(calls[0]?.tool_choice, { type: "auto" });
});

test("a result too large to send is replaced by an error, in the model's input and the sources", async () => {
  const huge: AssistantTool<Record<string, never>> = {
    name: "game_market",
    description: "a game's contracts and their prices",
    kind: "read",
    external: false,
    input: z.object({}).strict(),
    run: () => Promise.resolve({ contracts: "x".repeat(MAX_RESULT_CHARS + 1) }),
  };
  const c = scripted([msg([toolUse("game_market", {})], "tool_use"), done]);
  const a = await converse("market?", [], FOCUS, c, [huge], ctx);
  assert.match(JSON.stringify(a.sources[0]?.data), /result too large to show/);
  const sent = JSON.stringify(c.calls[1]?.messages);
  assert.ok(sent.length < MAX_RESULT_CHARS, "the oversized result was sent");
});

test("a result carries the input it was read with, so an answer may quote the size asked for", async () => {
  const costs: AssistantTool<{ size: number }> = {
    name: "costs",
    description: "a contract's fees and slippage at a size",
    kind: "read",
    external: false,
    input: z.object({ size: z.number() }).strict(),
    run: () => Promise.resolve({ feeUsd: 0.35 }),
  };
  const c = scripted([
    msg([toolUse("costs", { size: 12 })], "tool_use"),
    msg([text("For 12 contracts the fee is $0.35.")], "end_turn"),
  ]);
  const a = await converse("fees for 12?", [], FOCUS, c, [costs], ctx);
  assert.deepEqual(a.sources[0]?.data, { input: { size: 12 }, feeUsd: 0.35 });
  assert.equal(a.mode, "model");
});

test("a tool error shows its cause: a failed query says why it failed, not only the query", () => {
  const failed = new Error("Failed query: select 1", { cause: new Error("Query read timeout") });
  assert.equal(errorText(failed), "Failed query: select 1\ncause: Query read timeout");
  assert.equal(errorText(new Error("no cause")), "no cause");
  assert.equal(errorText("plain"), "plain");
});
