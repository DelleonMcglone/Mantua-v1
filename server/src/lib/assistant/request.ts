/**
 * Task 032 — the model request of each round of a turn: the pinned model,
 * the versioned prompt and the focus line, every registered tool, and,
 * once the turn has used its tool calls, no further tool use. Pure.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { MAX_TOOL_CALLS } from "./execute.ts";
import { ASSISTANT_MODEL, focusLine, SYSTEM } from "./prompt.ts";
import { toApi, type AssistantTool } from "./registry.ts";
import type { Focus } from "./runtime.ts";

/** Model requests a turn may make; past the tool-call limit the model must answer. */
export const MAX_ROUNDS = 20;

export const request = (
  focus: Focus,
  messages: Anthropic.MessageParam[],
  tools: readonly AssistantTool[],
  calls: number,
): Anthropic.MessageCreateParamsNonStreaming => ({
  model: ASSISTANT_MODEL,
  max_tokens: 16_000,
  system: [
    { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
    { type: "text", text: focusLine(focus) },
  ],
  thinking: { type: "adaptive" },
  output_config: { effort: "medium" },
  tools: tools.map(toApi),
  tool_choice: { type: calls >= MAX_TOOL_CALLS ? "none" : "auto" },
  messages,
});
