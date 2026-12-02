/**
 * Task 030 — the research agent loop on the Messages API. The runtime,
 * not the model, enforces the budget (tool calls, tokens, wall time), the
 * tool allowlist and the output schema. A run that exceeds its budget,
 * is refused, stops early or returns output that fails the schema ends
 * with no findings (fail closed) and says why. The model client is
 * injected, so tests use a scripted one and never call the API.
 */

import type Anthropic from "@anthropic-ai/sdk";
import type { Budget, Scope, SourceRecord } from "../types.ts";
import { executeTool, type ResearchReaders, type RunState } from "./executor.ts";
import { extractJson, findingsOutputSchema, type FindingsOutput } from "./output.ts";
import { FINDINGS_PROMPT_VERSION, FINDINGS_SYSTEM, RESEARCH_MODEL } from "./prompt.ts";
import { TOOLS } from "./tools.ts";

export interface ModelClient {
  create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
}
export type RunStatus = "ok" | "budget_exceeded" | "invalid_output" | "refused" | "error";
export interface AgentRun {
  status: RunStatus;
  detail: string;
  model: string;
  promptVersion: string;
  output: FindingsOutput | null;
  retrieved: Map<string, SourceRecord>;
  suspicious: Set<string>;
  usage: { toolCalls: number; inputTokens: number; outputTokens: number; wallMs: number };
}

export const DEFAULT_BUDGET: Budget = { toolCalls: 24, tokens: 400_000, wallMs: 300_000 };

const scopeText = (s: Scope): string =>
  `Scope: ${s.kind} — games ${s.gameIds.join(", ")}. As of ${new Date(s.asOfMs).toISOString()}. Research what matters for these games and return findings.`;

/**
 * @param scope one game or a slate, with the as_of time
 * @param client the model client
 * @param readers read-only data access
 * @param budget limits the runtime enforces
 * @param now the clock (injected for tests)
 */
export async function runFindingsAgent(
  scope: Scope,
  client: ModelClient,
  readers: ResearchReaders,
  budget: Budget = DEFAULT_BUDGET,
  now: () => number = Date.now,
): Promise<AgentRun> {
  const start = now();
  const state: RunState = { scope, retrieved: new Map(), suspicious: new Set(), toolCalls: 0 };
  const usage = { toolCalls: 0, inputTokens: 0, outputTokens: 0, wallMs: 0 };
  const done = (
    status: RunStatus,
    detail: string,
    output: FindingsOutput | null = null,
  ): AgentRun => {
    usage.toolCalls = state.toolCalls;
    usage.wallMs = now() - start;
    return {
      status,
      detail,
      model: RESEARCH_MODEL,
      promptVersion: FINDINGS_PROMPT_VERSION,
      output,
      retrieved: state.retrieved,
      suspicious: state.suspicious,
      usage,
    };
  };
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: scopeText(scope) }];
  for (;;) {
    if (now() - start > budget.wallMs) return done("budget_exceeded", "wall-time budget exceeded");
    let res: Anthropic.Message;
    try {
      res = await client.create({
        model: RESEARCH_MODEL,
        max_tokens: 16_000,
        system: [{ type: "text", text: FINDINGS_SYSTEM, cache_control: { type: "ephemeral" } }],
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        tools: TOOLS,
        messages,
      });
    } catch (e) {
      return done("error", e instanceof Error ? e.message : String(e));
    }
    usage.inputTokens += res.usage.input_tokens;
    usage.outputTokens += res.usage.output_tokens;
    if (usage.inputTokens + usage.outputTokens > budget.tokens)
      return done("budget_exceeded", "token budget exceeded");
    if (res.stop_reason === "refusal") return done("refused", "the model declined the request");
    if (res.stop_reason === "max_tokens")
      return done("invalid_output", "the reply was cut off at max_tokens");
    messages.push({ role: "assistant", content: res.content });
    const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
      const parsed = findingsOutputSchema.safeParse(extractJson(text));
      return parsed.success
        ? done("ok", `${String(parsed.data.findings.length)} proposals`, parsed.data)
        : done(
            "invalid_output",
            `output failed the findings schema: ${parsed.error.issues
              .map((i) => i.message)
              .slice(0, 3)
              .join("; ")}`,
          );
    }
    if (state.toolCalls + calls.length > budget.toolCalls)
      return done("budget_exceeded", "tool-call budget exceeded");
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const c of calls) {
      const input =
        typeof c.input === "object" && c.input !== null ? (c.input as Record<string, unknown>) : {};
      const r = await executeTool(c.name, input, state, readers);
      results.push({
        type: "tool_result",
        tool_use_id: c.id,
        content: JSON.stringify(r.content),
        is_error: r.isError,
      });
    }
    messages.push({ role: "user", content: results });
  }
}
