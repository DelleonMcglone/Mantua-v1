/**
 * Task 032 — the assistant's evaluation: every question of
 * `docs/assistant/eval-set.json` asked of the real model over Mantua's
 * data, read-only (both actions run as dry runs), scored and written to
 * `assistant-eval.md` and `.json`.
 *
 *   npm run assistant:eval -w @mantua/server -- out=../assistant-eval [only=Q001,Q002]
 *
 * Each question runs in its own process (`assistant-eval-one.ts`, heap
 * EVAL_QUESTION_HEAP_MB, default 4096; timeout EVAL_QUESTION_TIMEOUT_MS,
 * default 15 minutes) and its result is written to `out/results/` as soon
 * as it finishes. Run again over the same `out` to skip the questions
 * already answered (a crashed or timed-out question is asked again); the
 * time and placeholders of the first run are kept in `out/meta.json`.
 *
 * In production it runs through `.github/workflows/assistant-eval.yml` on a
 * read-only connection. Needs ANTHROPIC_API_KEY.
 *
 * With AGENT_INFRA=operator the questions are answered on the new loop, and
 * each model call's usage is kept in `out/usage.jsonl`. One directory holds
 * one loop's results.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { db } from "../db/client.ts";
import type { EvalItem } from "../lib/assistant/eval.ts";
import { askInChild } from "../lib/assistant/eval-child.ts";
import { runPending, selectItems } from "../lib/assistant/eval-loop.ts";
import { slateFill, substitute } from "../lib/assistant/eval-run.ts";
import { readMeta, writeMeta, writeReport, type EvalMeta } from "../lib/assistant/eval-store.ts";
import { ASSISTANT_MODEL, ASSISTANT_PROMPT_VERSION } from "../lib/assistant/prompt.ts";
import { capabilityOn } from "../lib/capabilities.ts";
import { errorText } from "../lib/error-text.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const numEnv = (k: string, d: number) => {
  const v = Number(process.env[k] ?? "");
  return Number.isFinite(v) && v > 0 ? v : d;
};

/** The stored run's meta, or a new one. A directory made with another model or prompt is not continued. */
async function metaFor(out: string): Promise<EvalMeta> {
  const stored = readMeta(out);
  const newLoop = capabilityOn("AGENT_INFRA", "operator");
  if (stored) {
    if ((stored.loop === "agent-infra") !== newLoop)
      throw new Error(`${out} holds results from the other loop; use a new out directory`);
    if (stored.model !== ASSISTANT_MODEL || stored.promptVersion !== ASSISTANT_PROMPT_VERSION)
      throw new Error(
        `${out} holds results for ${stored.model} / ${stored.promptVersion}, not ${ASSISTANT_MODEL} / ${ASSISTANT_PROMPT_VERSION}; use a new out directory`,
      );
    return stored;
  }
  const now = Date.now();
  const meta: EvalMeta = {
    model: ASSISTANT_MODEL,
    promptVersion: ASSISTANT_PROMPT_VERSION,
    at: new Date(now).toISOString(),
    now,
    fill: await slateFill(db, now),
    ...(newLoop ? { loop: "agent-infra" as const } : {}),
  };
  writeMeta(out, meta);
  return meta;
}

async function main(): Promise<void> {
  if (!process.env["ANTHROPIC_API_KEY"]) throw new Error("ANTHROPIC_API_KEY is not set");
  const set = JSON.parse(
    readFileSync(new URL("../../../docs/assistant/eval-set.json", import.meta.url), "utf8"),
  ) as { items: EvalItem[] };
  const out = resolve(arg("out", "../assistant-eval"));
  const items = selectItems(set.items, arg("only", "").split(",").filter(Boolean));
  const meta = await metaFor(out);
  const heapMb = numEnv("EVAL_QUESTION_HEAP_MB", 4096);
  const timeoutMs = numEnv("EVAL_QUESTION_TIMEOUT_MS", 15 * 60_000);
  const one = fileURLToPath(new URL("./assistant-eval-one.ts", import.meta.url));
  const tsx = import.meta.resolve("tsx");
  const r = await runPending({
    items,
    set: set.items,
    out,
    meta,
    log: (l) => {
      console.log(l);
    },
    ask: askInChild({
      out,
      timeoutMs,
      command: (item) => ({
        cmd: process.execPath,
        args: [
          `--max-old-space-size=${String(heapMb)}`,
          "--import",
          tsx,
          one,
          `id=${item.id}`,
          `out=${out}`,
        ],
      }),
      question: (item) => substitute(item.question, meta.fill),
    }),
  });
  const md = writeReport(out, set.items, meta);
  console.log(`asked ${String(r.asked)}, skipped ${String(r.skipped)} already answered`);
  console.log(md.slice(0, 16).join("\n"));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
