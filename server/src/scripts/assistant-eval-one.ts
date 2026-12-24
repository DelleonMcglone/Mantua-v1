/**
 * Task 032 — one evaluation question, in a process of its own (started by
 * `assistant-eval.ts`, never by hand): asks the question with the run's
 * time and placeholders from `out/meta.json`, continues a follow-up from
 * its first question's stored result, and writes the result to
 * `out/results/<id>.json`.
 *
 *   node --import tsx src/scripts/assistant-eval-one.ts id=Q001 out=/abs/assistant-eval
 */

import Anthropic from "@anthropic-ai/sdk";
import { guardInference } from "../lib/inference-gate/gate.ts";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import type { EvalItem } from "../lib/assistant/eval.ts";
import { runQuestion } from "../lib/assistant/eval-run.ts";
import { readMeta, readRecord, writeRecord } from "../lib/assistant/eval-store.ts";
import { errorText } from "../lib/error-text.ts";

const arg = (k: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? "";

async function main(): Promise<void> {
  const key = process.env["ANTHROPIC_API_KEY"];
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const [id, out] = [arg("id"), arg("out")];
  const meta = readMeta(out);
  if (!meta) throw new Error(`no meta.json in ${out}`);
  const set = JSON.parse(
    readFileSync(new URL("../../../docs/assistant/eval-set.json", import.meta.url), "utf8"),
  ) as { items: EvalItem[] };
  const item = set.items.find((i) => i.id === id);
  if (!item) throw new Error(`no question ${id}`);
  const prior = item.after ? readRecord(out, item.after) : null;
  const a = guardInference(new Anthropic({ apiKey: key }), {
    destination: "anthropic",
    surface: "assistant",
  });
  const log = (line: string) => {
    console.error(`[${id}] ${line.slice(0, 300)}`);
  };
  const answer =
    meta.loop === "agent-infra"
      ? (await import("../lib/assistant/eval-new-loop.ts")).evalAnswer((row) => {
          appendFileSync(join(out, "usage.jsonl"), `${JSON.stringify(row)}\n`);
        }, log)
      : undefined;
  writeRecord(
    out,
    await runQuestion(db, { create: (p) => a.messages.create(p) }, item, meta, prior, log, answer),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
