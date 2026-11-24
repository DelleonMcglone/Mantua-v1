/**
 * Task 032 (Stage 2 gate fix) — one evaluation question reduced to its
 * result: tool names but no tool results, the conversation as text for a
 * follow-up, and a model failure recorded as an error.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import type { DB } from "../../db/client.ts";
import { msg, scripted, text, toolUse } from "../research/agent-fake.ts";
import type { EvalItem } from "./eval.ts";
import { runQuestion, substitute } from "./eval-run.ts";

const db = null as unknown as DB;
const META = { now: Date.parse("2026-11-24T00:00:00Z"), fill: { CONTRACT: "tok-1" } };
const ITEM: EvalItem = {
  id: "Q060",
  category: "tool:create_preview",
  question: "Make a preview for {CONTRACT}",
  expectTools: [["create_preview"]],
  mode: "answer",
};

test("a question's result keeps tool names, not tool results", async () => {
  const c = scripted([
    msg([toolUse("create_preview", { contractId: "tok-1" })], "tool_use"),
    msg([text("The preview is ready to open.")], "end_turn"),
  ]);
  const r = await runQuestion(db, c, ITEM, META, null);
  assert.equal(r.question, "Make a preview for tok-1");
  assert.equal(r.mode, "model");
  assert.deepEqual(r.tools, ["create_preview"]);
  assert.equal(r.score.tools, true);
  assert.ok(!JSON.stringify(r).includes("pv-eval"), "a tool result was kept");
  assert.deepEqual(Object.keys(r).sort(), [
    "category",
    "finishedAt",
    "focus",
    "history",
    "id",
    "mode",
    "question",
    "rewriteReasons",
    "score",
    "text",
    "tools",
  ]);
});

test("a follow-up continues the stored conversation", async () => {
  const c = scripted([msg([text("Still no preview.")], "end_turn")]);
  const prior = {
    history: [
      { role: "user" as const, text: "first" },
      { role: "assistant" as const, text: "first answer" },
    ],
    focus: { gameIds: ["2026_12_TEN_JAX"], note: null },
  };
  const r = await runQuestion(db, c, { ...ITEM, id: "Q061", after: "Q060" }, META, prior);
  assert.deepEqual(
    c.calls[0]?.messages.slice(0, 3).map((m) => m.role),
    ["user", "assistant", "user"],
  );
  assert.deepEqual(
    r.history.map((h) => h.text),
    ["first", "first answer", "Make a preview for tok-1", "Still no preview."],
  );
});

test("a model failure is recorded as an error result", async () => {
  const r = await runQuestion(
    db,
    { create: () => Promise.reject(new Error("overloaded")) },
    ITEM,
    META,
    null,
  );
  assert.equal(r.mode, "error");
  assert.equal(r.text, "overloaded");
  assert.equal(r.score.shownChecked, false);
});

test("placeholders are filled from the run's meta; an unknown one becomes its name", () => {
  assert.equal(substitute("{GAME} {CONTRACT}", { GAME: "g" }), "g CONTRACT");
});
