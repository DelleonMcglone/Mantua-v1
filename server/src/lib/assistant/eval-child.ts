/**
 * Task 032 — asking one evaluation question in a process of its own. The
 * child (`scripts/assistant-eval-one.ts`) writes the question's result to
 * the output directory and exits, so whatever the question's tools read
 * is freed with the process, a heap limit bounds one question, and a
 * crash or a hang loses that question only: the parent records it as an
 * error result (asked again on a re-run) and goes on.
 */

import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import type { EvalItem } from "./eval.ts";
import { failedRecord } from "./eval-run.ts";
import { readRecord, recordPath, type EvalRecord } from "./eval-store.ts";

export interface ChildExit {
  code: number | null;
  signal: string | null;
  timedOut: boolean;
  /** the end of the child's stderr, which is also passed through */
  stderrTail: string;
}

const TAIL = 8_192;

/** Runs a command to its end or its timeout (then killed). */
export function runChild(cmd: string, args: readonly string[], timeoutMs: number) {
  return new Promise<ChildExit>((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "inherit", "pipe"] });
    let tail = "";
    let timedOut = false;
    child.stderr.on("data", (b: Buffer) => {
      process.stderr.write(b);
      tail = (tail + b.toString("utf8")).slice(-TAIL);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    const done = (code: number | null, signal: string | null) => {
      clearTimeout(timer);
      resolve({ code, signal, timedOut, stderrTail: tail });
    };
    child.on("error", (e) => {
      tail += `\n${e.message}`;
      done(null, null);
    });
    child.on("close", done);
  });
}

/** @returns why a child that wrote no result failed */
export function failureReason(e: ChildExit, timeoutMs: number): string {
  if (e.timedOut) return `timed out after ${String(Math.round(timeoutMs / 1000))} s`;
  const how = e.signal ? `signal ${e.signal}` : `exit code ${String(e.code)}`;
  if (/heap out of memory|Reached heap limit/i.test(e.stderrTail))
    return `ran out of memory (${how})`;
  const last = e.stderrTail.trim().split("\n").at(-1)?.slice(0, 300) ?? "";
  return `the question's process ended with ${how} and no result${last ? `: ${last}` : ""}`;
}

export interface AskInChild {
  out: string;
  timeoutMs: number;
  /** the command and arguments that ask one question */
  command: (item: EvalItem) => { cmd: string; args: string[] };
  /** the question as asked, for a failure's record */
  question: (item: EvalItem) => string;
}

/** @returns an `ask` for the loop that runs every question in its own process */
export const askInChild =
  (o: AskInChild) =>
  async (item: EvalItem): Promise<EvalRecord> => {
    rmSync(recordPath(o.out, item.id), { force: true });
    const { cmd, args } = o.command(item);
    const exit = await runChild(cmd, args, o.timeoutMs);
    const r = readRecord(o.out, item.id);
    return r?.id === item.id
      ? r
      : failedRecord(item, o.question(item), failureReason(exit, o.timeoutMs));
  };
