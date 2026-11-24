/**
 * Task 032 (Stage 2 gate fix) — the evaluation loop writes each result as
 * soon as its question finishes, a re-run skips what is answered (and
 * asks errors again), and nothing of a question is kept once the next
 * starts.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import type { EvalItem } from "./eval.ts";
import { runPending, selectItems } from "./eval-loop.ts";
import { failedRecord } from "./eval-run.ts";
import { readRecord, recordPath, writeMeta, writeRecord, type EvalRecord } from "./eval-store.ts";

const item = (id: string, after?: string): EvalItem => ({
  id,
  category: "tool:list_games",
  question: `question ${id}`,
  expectTools: [],
  mode: "answer",
  ...(after ? { after } : {}),
});
const SET = [item("Q1"), item("Q2"), item("Q3", "Q1")];
const META = { model: "m", promptVersion: "p", at: "2026-11-24T00:00:00.000Z", now: 0, fill: {} };
const answer = (it: EvalItem, text = "an answer"): EvalRecord => ({
  ...failedRecord(it, it.question, "unused"),
  mode: "model",
  text,
  score: {
    ...failedRecord(it, it.question, "").score,
    mode: true,
    shownChecked: true,
    problems: [],
  },
});
const dir = () => {
  const out = mkdtempSync(join(tmpdir(), "assistant-eval-"));
  writeMeta(out, META);
  return out;
};
const report = (out: string) =>
  (
    JSON.parse(readFileSync(join(out, "assistant-eval.json"), "utf8")) as { ran: { id: string }[] }
  ).ran.map((r) => r.id);

test("each result and the report are on disk before the next question starts", async () => {
  const out = dir();
  const seen: string[][] = [];
  await runPending({
    items: SET,
    set: SET,
    out,
    meta: META,
    ask: (it) => {
      seen.push(SET.filter((x) => existsSync(recordPath(out, x.id))).map((x) => x.id));
      if (it.id !== "Q1") assert.deepEqual(report(out), seen.at(-1));
      return Promise.resolve(answer(it));
    },
  });
  assert.deepEqual(seen, [[], ["Q1"], ["Q1", "Q2"]]);
  assert.deepEqual(report(out), ["Q1", "Q2", "Q3"]);
  assert.ok(existsSync(join(out, "assistant-eval.md")));
});

test("a crash keeps every question done before it", async () => {
  const out = dir();
  const run = runPending({
    items: SET,
    set: SET,
    out,
    meta: META,
    ask: (it) =>
      it.id === "Q2" ? Promise.reject(new Error("killed")) : Promise.resolve(answer(it)),
  });
  await assert.rejects(run, /killed/);
  assert.equal(readRecord(out, "Q1")?.mode, "model");
  assert.deepEqual(report(out), ["Q1"]);
});

test("a re-run skips answered questions and asks errors again", async () => {
  const out = dir();
  writeRecord(out, answer(item("Q1")));
  writeRecord(out, failedRecord(item("Q2"), "question Q2", "timed out after 900 s"));
  const asked: string[] = [];
  const r = await runPending({
    items: SET,
    set: SET,
    out,
    meta: META,
    ask: (it) => (asked.push(it.id), Promise.resolve(answer(it))),
  });
  assert.deepEqual(asked, ["Q2", "Q3"]);
  assert.deepEqual(r, { asked: 2, skipped: 1 });
  assert.equal(readRecord(out, "Q2")?.mode, "model");
  assert.deepEqual(report(out), ["Q1", "Q2", "Q3"]);
});

test("the loop keeps nothing of a question once the next starts", async () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const out = dir();
  const refs: WeakRef<object>[] = [];
  const items = Array.from({ length: 4 }, (_, k) => item(`Q${String(k + 1)}`));
  await runPending({
    items,
    set: items,
    out,
    meta: META,
    ask: async (it) => {
      await new Promise((r) => setImmediate(r));
      gc();
      for (const [k, ref] of refs.entries())
        assert.ok(ref.deref() === undefined, `question ${String(k + 1)} is still held`);
      const r = { ...answer(it), held: new Array<number>(250_000).fill(1) };
      refs.push(new WeakRef(r));
      return r;
    },
  });
  assert.equal(refs.length, 4);
});

test("only selects the named questions and their follow-ups", () => {
  assert.deepEqual(
    selectItems(SET, ["Q1"]).map((i) => i.id),
    ["Q1", "Q3"],
  );
  assert.equal(selectItems(SET, []).length, 3);
});
