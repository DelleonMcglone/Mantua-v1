/**
 * Task 032 — what a tool is to the assistant: a name, a description, a
 * strict input schema, whether it reads or acts, and a handler that calls
 * an existing Mantua module. The registry is the allowlist: the loop runs
 * only tools in it, and there is no live-trading, settings, risk-policy,
 * permission or credential tool to register.
 */

import type Anthropic from "@anthropic-ai/sdk";
import type { DB } from "../../db/client.ts";
import { z, type ZodType } from "zod";

export interface ToolContext {
  db: DB;
  now: number;
  /** The user's default paper account, from settings (not from chat). */
  accountId: string;
  /** The conversation the turn belongs to, when there is one (Task 033 links decisions to it). */
  conversationId?: string;
  /** The decision whose step this is, when a step of the decision flow calls the tool. */
  decisionId?: string;
  /**
   * Set by the new loop (B4): a result the model may not read goes to the
   * operator's screen, and the model is given only a view of it. A tool that
   * asks the rights registry before it reads may then read for the screen.
   */
  viewsOnly?: true;
  /** Told each tool call as it starts (the evaluation logs them, so a crash shows the last one). */
  trace?: (line: string) => void;
}
export interface AssistantTool<I = unknown> {
  name: string;
  description: string;
  kind: "read" | "action";
  input: ZodType<I>;
  /** Whether results carry third-party text (research, news, titles): wrapped as untrusted data. */
  external: boolean;
  run(input: I, ctx: ToolContext): Promise<unknown>;
}

/** @returns the tool as the Messages API takes it, its schema from zod */
export function toApi(t: AssistantTool): Anthropic.Tool {
  const schema = z.toJSONSchema(t.input) as Record<string, unknown>;
  delete schema["$schema"];
  return {
    name: t.name,
    description: `${t.kind === "action" ? "[action] " : ""}${t.description}`,
    input_schema: { type: "object", ...schema },
  };
}

/** Kinds of capability no assistant tool may have, checked by name and description. */
export const FORBIDDEN =
  /\b(live|real[- ]money|withdraw|transfer|settings?|risk[- ]policy|permissions?|credentials?|api[- ]?key|password|kill[- ]switch|execute|place[_ ]order|cancel)\b/i;
