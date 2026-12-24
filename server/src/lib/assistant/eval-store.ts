/**
 * Task 032 — the evaluation's output directory. Each question's result is
 * its own file, `results/<id>.json`, written (atomically) as soon as the
 * question finishes, so a crash or a timeout keeps every question done
 * before it, and a re-run over the same directory skips the questions
 * already answered. `meta.json` fixes the model, prompt version, time and
 * placeholders for every question of the directory. The report
 * (`assistant-eval.json` and `.md`) is rebuilt from the result files.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { EvalItem, Scored } from "./eval.ts";
import { renderEval } from "./eval-render.ts";
import type { Answer, Focus } from "./runtime.ts";

export interface EvalMeta {
  model: string;
  promptVersion: string;
  at: string;
  /** unix ms every question reads as of */
  now: number;
  fill: Record<string, string>;
  /** Set when the questions are answered on the new loop (B4); absent: the existing loop. */
  loop?: "agent-infra";
}
export type Turn = { role: "user" | "assistant"; text: string };
/** One question's result: what the report needs and what a follow-up continues from. */
export interface EvalRecord {
  id: string;
  category: string;
  question: string;
  mode: Answer["mode"];
  text: string;
  tools: string[];
  score: Scored;
  /** why the first answer was rewritten (absent in results from before 2026-11-24) */
  rewriteReasons?: string[];
  /** the conversation up to and including this answer, as text */
  history: Turn[];
  focus: Focus;
  finishedAt: string;
}

const results = (out: string) => join(out, "results");
export const recordPath = (out: string, id: string) => join(results(out), `${id}.json`);

/** Writes a file whole or not at all. */
export function writeAtomic(path: string, body: string): void {
  const tmp = `${path}.${String(process.pid)}.tmp`;
  writeFileSync(tmp, body);
  renameSync(tmp, path);
}

const readJson = (path: string): unknown =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;

export const readMeta = (out: string) => readJson(join(out, "meta.json")) as EvalMeta | null;
export function writeMeta(out: string, meta: EvalMeta): void {
  mkdirSync(results(out), { recursive: true });
  writeAtomic(join(out, "meta.json"), JSON.stringify(meta, null, 2));
}

export const readRecord = (out: string, id: string) =>
  readJson(recordPath(out, id)) as EvalRecord | null;
export function writeRecord(out: string, r: EvalRecord): void {
  mkdirSync(results(out), { recursive: true });
  writeAtomic(recordPath(out, r.id), JSON.stringify(r, null, 2));
}

/** Answered means a result that is not an error: errors (a crash, a timeout, an API failure) are asked again. */
export const answered = (r: EvalRecord | null): r is EvalRecord => r !== null && r.mode !== "error";

/** @returns every stored result, keyed by question id */
export function readRecords(out: string): Map<string, EvalRecord> {
  const dir = results(out);
  const m = new Map<string, EvalRecord>();
  if (!existsSync(dir)) return m;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const r = readJson(join(dir, f)) as EvalRecord | null;
    if (r) m.set(r.id, r);
  }
  return m;
}

/**
 * Rebuilds `assistant-eval.json` and `.md` from every stored result, in
 * the set's order.
 * @returns the report's markdown lines
 */
export function writeReport(out: string, set: readonly EvalItem[], meta: EvalMeta): string[] {
  const stored = readRecords(out);
  const rows = set.flatMap((item) => {
    const r = stored.get(item.id);
    return r ? [{ item, r }] : [];
  });
  const { now: _now, ...shown } = meta;
  writeAtomic(
    join(out, "assistant-eval.json"),
    JSON.stringify(
      {
        meta: shown,
        ran: rows.map(({ r }) => ({
          id: r.id,
          question: r.question,
          mode: r.mode,
          text: r.text,
          tools: r.tools,
          score: r.score,
          rewriteReasons: r.rewriteReasons ?? null,
        })),
      },
      null,
      2,
    ),
  );
  const md = renderEval(
    rows.map(({ item, r }) => ({
      item,
      question: r.question,
      answer: { mode: r.mode, text: r.text },
      score: r.score,
    })),
    shown,
  );
  writeAtomic(join(out, "assistant-eval.md"), md.join("\n"));
  return md;
}
