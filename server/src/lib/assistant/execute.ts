/**
 * Task 032 — running the tools the model asks for: only registered tools,
 * with inputs that pass their schema, at most MAX_TOOL_CALLS a turn. Each
 * result gets an id (R1, R2, …) that the answer's sources show; results
 * with third-party text go to the model inside the untrusted-data
 * envelope. A tool error is a result, not a crash. Game ids in a tool's
 * input become the conversation's focus.
 *
 * Bounded (correction 2026-11-24): tool calls run one at a time in the
 * process, across every turn, in the order asked. Several contract tools
 * read the whole venue's last week and cache it only once the read ends,
 * so calls run side by side each held a copy (Q080 ran out of a 2 GB heap;
 * others timed out). One at a time, the first read fills the cache and
 * the rest use it. A result too large to send is replaced by an error.
 * Each result carries the input it was read with, so a size or a window
 * the user gave is a value of the result.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { wrapExternalResult } from "../agent/untrusted.ts";
import type { AssistantTool, ToolContext } from "./registry.ts";
import type { Sourced } from "./table.ts";

export const MAX_TOOL_CALLS = 16;
/** The largest tool result, as JSON characters, sent to the model and kept as a source. */
export const MAX_RESULT_CHARS = 60_000;
export const GAME_ID = /\b\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}\b/g;

let lane: Promise<unknown> = Promise.resolve();
/** @returns `f` run after every tool call queued before it in this process has finished */
export function oneAtATime<T>(f: () => Promise<T>): Promise<T> {
  const run = lane.then(f, f);
  lane = run.catch(() => undefined);
  return run;
}

/**
 * A failed tool's error, with its cause: a database error's message is
 * the query ("Failed query: …"), and the cause (a timeout, a dropped
 * connection) is what says why.
 */
export function errorText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const cause = e.cause instanceof Error ? e.cause.message : null;
  return cause && !e.message.includes(cause) ? `${e.message}\ncause: ${cause}` : e.message;
}

export const tooLarge = (chars: number) => ({
  error: `result too large to show (${String(chars)} characters): ask about fewer games or contracts`,
});

/** The result with the input it was read with (a size or a window the answer may quote). */
export const withInput = (input: unknown, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? { input, ...v } : { input, result: v };

/**
 * @param byName the registered tools
 * @param ctx what tools read with
 * @param sources this turn's results so far (appended to)
 * @param focus the conversation's focus (updated)
 * @returns a function that runs one tool call and gives its result block
 */
export function executor(
  byName: ReadonlyMap<string, AssistantTool>,
  ctx: ToolContext,
  sources: (Sourced & { input: unknown })[],
  focus: { gameIds: string[] },
) {
  const runOne = async (u: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> => {
    const t = byName.get(u.name);
    const parsed = t?.input.safeParse(u.input);
    const refused = !t
      ? `no tool ${u.name}`
      : !parsed?.success
        ? "invalid input"
        : sources.length >= MAX_TOOL_CALLS
          ? "tool-call limit reached"
          : null;
    if (!t || !parsed?.success || refused)
      return {
        type: "tool_result",
        tool_use_id: u.id,
        is_error: true,
        content: JSON.stringify({ error: refused }),
      };
    const resultId = `R${String(sources.length + 1)}`;
    ctx.trace?.(`${resultId} ${t.name} ${JSON.stringify(parsed.data)}`);
    const read = await t.run(parsed.data, ctx).catch((e: unknown) => ({ error: errorText(e) }));
    const chars = JSON.stringify(read ?? null).length;
    const data = withInput(parsed.data, chars > MAX_RESULT_CHARS ? tooLarge(chars) : read);
    sources.push({ resultId, tool: t.name, data, input: parsed.data });
    const games = JSON.stringify(parsed.data).match(GAME_ID) ?? [];
    if (games.length) focus.gameIds = [...new Set(games)];
    return {
      type: "tool_result",
      tool_use_id: u.id,
      content: JSON.stringify({
        resultId,
        data: t.external ? wrapExternalResult(t.name, data) : data,
      }),
    };
  };
  return (u: Anthropic.ToolUseBlock) => oneAtATime(() => runOne(u));
}
