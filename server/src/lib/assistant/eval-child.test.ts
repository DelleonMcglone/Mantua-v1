/**
 * Task 032 (Stage 2 gate fix) — a question asked in its own process: the
 * result the child wrote is used; a child that runs out of memory, hangs
 * or exits without a result becomes an error result for that question
 * only.
 */

import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { EvalItem } from "./eval.ts";
import { askInChild } from "./eval-child.ts";
import { failedRecord } from "./eval-run.ts";
import { recordPath, writeRecord } from "./eval-store.ts";

const ITEM: EvalItem = {
  id: "Q9",
  category: "multi_step",
  question: "q",
  expectTools: [],
  mode: "answer",
};
const ask = (out: string, script: string, timeoutMs = 20_000) =>
  askInChild({
    out,
    timeoutMs,
    command: () => ({ cmd: process.execPath, args: ["-e", script] }),
    question: () => "the question",
  })(ITEM);
const out = () => mkdtempSync(join(tmpdir(), "assistant-eval-child-"));

test("the result the child wrote is returned", async () => {
  const o = out();
  const rec = { ...failedRecord(ITEM, "the question", "x"), mode: "model", text: "from the child" };
  const r = await ask(
    o,
    `require("node:fs").mkdirSync(${JSON.stringify(join(o, "results"))},{recursive:true});` +
      `require("node:fs").writeFileSync(${JSON.stringify(recordPath(o, ITEM.id))}, ${JSON.stringify(JSON.stringify(rec))})`,
  );
  assert.equal(r.mode, "model");
  assert.equal(r.text, "from the child");
});

test("a child out of memory becomes an error result, and an old result is not reused", async () => {
  const o = out();
  writeRecord(o, { ...failedRecord(ITEM, "the question", "x"), text: "stale" });
  const r = await ask(
    o,
    `process.stderr.write("FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\\n"); process.exit(134)`,
  );
  assert.equal(r.mode, "error");
  assert.match(r.text, /ran out of memory \(exit code 134\)/);
  assert.equal(r.score.shownChecked, false);
  assert.equal(r.question, "the question");
});

test("a hanging child is killed at the timeout", async () => {
  const started = Date.now();
  const r = await ask(out(), "setInterval(() => {}, 1000)", 300);
  assert.equal(r.mode, "error");
  assert.match(r.text, /timed out/);
  assert.ok(Date.now() - started < 10_000);
});

test("a child that exits without a result says how it ended", async () => {
  const r = await ask(out(), `console.error("boom"); process.exit(1)`);
  assert.match(r.text, /exit code 1 and no result: boom/);
});
