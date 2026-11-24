/**
 * Task 032 — running the tools the model asks for: only registered tools,
 * with inputs that pass their schema, at most MAX_TOOL_CALLS a turn. Each
 * result gets an id (R1, R2, …) that the answer's sources show; results
 * with third-party text go to the model inside the untrusted-data
 * envelope. A tool error is a result, not a crash. Game ids in a tool's
 * input become the conversation's focus.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { wrapExternalResult } from "../agent/untrusted.ts";
import type { AssistantTool, ToolContext } from "./registry.ts";
import type { Sourced } from "./table.ts";

export const MAX_TOOL_CALLS = 16;
const GAME_ID = /\b\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}\b/g;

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
  return async (u: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> => {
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
    const data = await t
      .run(parsed.data, ctx)
      .catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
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
}
