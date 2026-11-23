/**
 * Task 032 — the assistant's evaluation: every question of
 * `docs/assistant/eval-set.json` asked of the real model over Mantua's
 * data, read-only (both actions run as dry runs), scored and written to
 * `assistant-eval.md` and `.json`.
 *
 *   npm run assistant:eval -w @mantua/server -- out=../assistant-eval [only=Q001,Q002]
 *
 * In production it runs through `.github/workflows/assistant-eval.yml` on a
 * read-only connection. Needs ANTHROPIC_API_KEY.
 */

import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import type { EvalItem } from "../lib/assistant/eval.ts";
import { renderEval } from "../lib/assistant/eval-render.ts";
import { runEval, slateFill } from "../lib/assistant/eval-run.ts";
import { ASSISTANT_MODEL, ASSISTANT_PROMPT_VERSION } from "../lib/assistant/prompt.ts";
import { errorText } from "../lib/error-text.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const key = process.env["ANTHROPIC_API_KEY"];
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const a = new Anthropic({ apiKey: key });
  const set = JSON.parse(
    readFileSync(new URL("../../../docs/assistant/eval-set.json", import.meta.url), "utf8"),
  ) as { items: EvalItem[] };
  const only = arg("only", "").split(",").filter(Boolean);
  const items = only.length
    ? set.items.filter(
        (i) => only.includes(i.id) || (i.after !== undefined && only.includes(i.after)),
      )
    : set.items;
  const now = Date.now();
  const ran = await runEval(db, { create: (p) => a.messages.create(p) }, items, now);
  const out = arg("out", "../assistant-eval");
  mkdirSync(out, { recursive: true });
  const meta = {
    model: ASSISTANT_MODEL,
    promptVersion: ASSISTANT_PROMPT_VERSION,
    at: new Date(now).toISOString(),
    fill: await slateFill(db, now),
  };
  writeFileSync(
    join(out, "assistant-eval.json"),
    JSON.stringify(
      {
        meta,
        ran: ran.map((r) => ({
          id: r.item.id,
          question: r.question,
          mode: r.answer.mode,
          text: r.answer.text,
          tools: r.answer.sources.map((s) => s.tool),
          score: r.score,
        })),
      },
      null,
      2,
    ),
  );
  const md = renderEval(ran, meta);
  writeFileSync(join(out, "assistant-eval.md"), md.join("\n"));
  console.log(md.slice(0, 16).join("\n"));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
