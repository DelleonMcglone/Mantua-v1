/**
 * AGENT-02 — typed tools and one checked turn on the neutral interface.
 * The behaviour follows the analytics assistant's loop (`lib/assistant`):
 * only registered tools run, inputs must pass their zod schema, a tool
 * error is a result, results with third-party text cross the existing
 * untrusted-data envelope (`wrapExternalResult`), and the final answer is
 * checked by the existing faithfulness check (`checkFaithfulness`) against
 * this turn's tool results. A failing answer is rewritten once; if it
 * still fails it is not shown. Every tool call and result is traced.
 */

import { z, type ZodType } from "zod";
import { wrapExternalResult } from "../agent/untrusted.ts";
import { checkFaithfulness, type Faithfulness } from "../assistant/faithful.ts";
import type { Attempt, GatedModel } from "./gated-model.ts";
import {
  assistantMessage,
  type NeutralMessage,
  type ToolCall,
  type ToolResultBlock,
  type ToolSpec,
  type Usage,
} from "./provider.ts";

export interface NeutralTool<I = unknown> {
  name: string;
  description: string;
  kind: "read" | "action";
  input: ZodType<I>;
  /** Whether results carry third-party text: wrapped as untrusted data. */
  external: boolean;
  run(input: I): Promise<unknown>;
}

/** @returns the tool as any provider is offered it, its schema from zod (as `assistant/registry.ts` builds it) */
export function toToolSpec(t: NeutralTool): ToolSpec {
  const schema = z.toJSONSchema(t.input) as Record<string, unknown>;
  delete schema["$schema"];
  return {
    name: t.name,
    description: `${t.kind === "action" ? "[action] " : ""}${t.description}`,
    inputSchema: { type: "object", ...schema },
  };
}

export interface TraceEntry {
  seq: number;
  resultId: string;
  tool: string;
  input: unknown;
  /** The tool's own result (before the untrusted envelope), or `{ error }`. */
  output: unknown;
  error: boolean;
  /** Whether the model was given the result inside the untrusted envelope. */
  wrapped: boolean;
}

export interface TurnResult {
  mode: "model" | "regenerated" | "withheld" | "error";
  text: string;
  trace: TraceEntry[];
  faithfulness: Faithfulness | null;
  /** Why an answer was rewritten or not shown. */
  problems: string[];
  /** The provider that answered last, and every attempt made. */
  provider: string | null;
  attempts: Attempt[];
  usage: Usage;
  model: string | null;
}

export interface TurnOptions {
  model: GatedModel;
  tools: readonly NeutralTool[];
  system: string;
  message: string;
  history?: readonly NeutralMessage[];
  maxRounds?: number;
  maxToolCalls?: number;
  maxOutputTokens?: number;
}

export const WITHHELD_ANSWER =
  "The answer could not be checked against the data, so it is not shown.";
export const REFUSED_ANSWER = "I can't help with that request.";

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** What the faithfulness check reads: each call's input and its result. */
export const evidenceOf = (trace: readonly TraceEntry[]): unknown[] =>
  trace.map((t) => ({ input: t.input, output: t.output }));

/** @returns the result of one checked turn; it never throws for a provider failure */
export async function runTurn(opts: TurnOptions): Promise<TurnResult> {
  const maxRounds = opts.maxRounds ?? 12;
  const maxToolCalls = opts.maxToolCalls ?? 16;
  const byName = new Map(opts.tools.map((t) => [t.name, t]));
  const specs = opts.tools.map(toToolSpec);
  const messages: NeutralMessage[] = [
    ...(opts.history ?? []),
    { role: "user", content: opts.message },
  ];
  const trace: TraceEntry[] = [];
  const attempts: Attempt[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let provider: string | null = null;
  let model: string | null = null;
  let problems: string[] = [];
  const done = (
    mode: TurnResult["mode"],
    text: string,
    faithfulness: Faithfulness | null,
  ): TurnResult => ({
    mode,
    text,
    trace,
    faithfulness,
    problems,
    provider,
    attempts,
    usage,
    model,
  });

  const runTool = async (call: ToolCall): Promise<ToolResultBlock> => {
    const tool = byName.get(call.name);
    const parsed = tool?.input.safeParse(call.input);
    const refused = !tool
      ? `no tool ${call.name}`
      : !parsed?.success
        ? "invalid input"
        : trace.length >= maxToolCalls
          ? "tool-call limit reached"
          : null;
    if (!tool || !parsed?.success || refused)
      return {
        type: "tool_result",
        tool_use_id: call.id,
        is_error: true,
        content: JSON.stringify({ error: refused }),
      };
    const resultId = `R${String(trace.length + 1)}`;
    const ran = await tool.run(parsed.data).then(
      (value: unknown) => ({ failed: false, value }),
      (e: unknown) => ({ failed: true, value: { error: errorText(e) } }),
    );
    const { failed, value: output } = ran;
    trace.push({
      seq: trace.length + 1,
      resultId,
      tool: tool.name,
      input: parsed.data,
      output,
      error: failed,
      wrapped: tool.external,
    });
    return {
      type: "tool_result",
      tool_use_id: call.id,
      ...(failed ? { is_error: true } : {}),
      content: JSON.stringify({
        resultId,
        data: tool.external ? wrapExternalResult(tool.name, output) : output,
      }),
    };
  };

  let rounds = 0;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    for (;;) {
      if ((rounds += 1) > maxRounds) {
        problems = [...problems, `no answer within ${String(maxRounds)} model rounds`];
        return done("withheld", WITHHELD_ANSWER, null);
      }
      const result = await opts.model.complete({
        system: opts.system,
        messages,
        tools: specs,
        maxOutputTokens: opts.maxOutputTokens ?? 4096,
      });
      attempts.push(...result.attempts);
      if (!result.ok) {
        problems = [...problems, result.code];
        return done("error", result.message, null);
      }
      provider = result.provider;
      model = result.response.model;
      usage.inputTokens += result.response.usage.inputTokens;
      usage.outputTokens += result.response.usage.outputTokens;
      if (result.response.stop === "refusal") {
        problems = [...problems, "the model refused"];
        return done("error", REFUSED_ANSWER, null);
      }
      messages.push(assistantMessage(result.response));
      if (result.response.toolCalls.length === 0) {
        const text = result.response.text.trim();
        const faithfulness = checkFaithfulness(text, evidenceOf(trace));
        const found = faithfulness.unsupported.map((u) => `not in any tool result: ${u.text}`);
        if (found.length === 0 && text.length > 0)
          return done(attempt === 0 ? "model" : "regenerated", text, faithfulness);
        problems = [...problems, ...(text.length === 0 ? ["empty answer"] : found)];
        messages.push({
          role: "user",
          content: `[Mantua check] Your answer was not shown: ${problems.join("; ")}. Rewrite it using only values in this turn's tool results. Answer the user directly; don't mention this check.`,
        });
        break;
      }
      // One at a time and in the order asked, as the assistant's loop runs them.
      const results: ToolResultBlock[] = [];
      for (const call of result.response.toolCalls) results.push(await runTool(call));
      messages.push({ role: "user", content: results });
    }
  }
  return done("withheld", WITHHELD_ANSWER, null);
}
