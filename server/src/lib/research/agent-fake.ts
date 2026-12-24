/**
 * Task 030 — a scripted model client for tests: replies are queued
 * Messages API responses, and every request is kept for inspection.
 */

import type Anthropic from "@anthropic-ai/sdk";
import type { ModelClient } from "./agent/runtime.ts";

/** @returns a model reply with the given blocks and stop reason */
export const msg = (
  content: Anthropic.ContentBlock[],
  stop: Anthropic.StopReason,
): Anthropic.Message =>
  ({
    id: "m",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50 },
  }) as unknown as Anthropic.Message;
export const toolUse = (name: string, input: Record<string, unknown>, id = "t1") =>
  ({
    type: "tool_use",
    id,
    name,
    input,
    caller: { type: "direct" },
  }) as unknown as Anthropic.ContentBlock;
export const text = (t: string) =>
  ({ type: "text", text: t, citations: null }) as unknown as Anthropic.ContentBlock;
export function scripted(
  replies: Anthropic.Message[],
): ModelClient & { calls: Anthropic.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  return {
    calls,
    create: (p) => (
      calls.push(p),
      Promise.resolve(replies.shift() ?? msg([text("{}")], "end_turn"))
    ),
  };
}
