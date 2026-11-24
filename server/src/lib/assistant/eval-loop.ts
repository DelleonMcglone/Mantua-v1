/**
 * Task 032 — the evaluation loop. Questions run one at a time; each
 * result is written to the output directory the moment it is known, the
 * report is rebuilt, and the result is dropped: the loop keeps nothing of
 * a question once the next starts. A question already answered in the
 * directory is skipped, so a re-run after a crash or a timeout continues
 * where the last one stopped.
 */

import type { EvalItem } from "./eval.ts";
import {
  answered,
  readRecord,
  writeRecord,
  writeReport,
  type EvalMeta,
  type EvalRecord,
} from "./eval-store.ts";

export interface LoopOptions {
  /** the questions to run, in order */
  items: readonly EvalItem[];
  /** the whole set, for the report's order */
  set: readonly EvalItem[];
  out: string;
  meta: EvalMeta;
  /** asks one question; never throws for a failed question, returns an error result */
  ask: (item: EvalItem) => Promise<EvalRecord>;
  log?: (line: string) => void;
}

/**
 * Asks one question and stores its result. Its own function, so the result
 * is gone with its frame when it returns: an async loop holding it in a
 * local would keep it alive while the next question runs.
 * @returns the log line
 */
async function askAndStore(o: LoopOptions, item: EvalItem): Promise<string> {
  const started = Date.now();
  const r = await o.ask(item);
  writeRecord(o.out, r);
  writeReport(o.out, o.set, o.meta);
  return `${r.mode} in ${String(Math.round((Date.now() - started) / 1000))} s`;
}

/** @returns how many questions were asked and how many were skipped as already answered */
export async function runPending(o: LoopOptions): Promise<{ asked: number; skipped: number }> {
  let asked = 0;
  let skipped = 0;
  for (const [k, item] of o.items.entries()) {
    const at = `${String(k + 1)}/${String(o.items.length)} ${item.id}`;
    if (answered(readRecord(o.out, item.id))) {
      skipped += 1;
      o.log?.(`${at} already answered, skipped`);
      continue;
    }
    const line = await askAndStore(o, item);
    asked += 1;
    o.log?.(`${at} ${line}`);
  }
  return { asked, skipped };
}

/** @returns the questions named in `only` and the follow-ups of those, or every question when `only` is empty */
export const selectItems = (items: readonly EvalItem[], only: readonly string[]) =>
  only.length
    ? items.filter((i) => only.includes(i.id) || (i.after !== undefined && only.includes(i.after)))
    : items;
