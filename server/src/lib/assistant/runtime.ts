/**
 * Task 032 — one chat turn. Refusals are decided before the model runs.
 * The model answers by calling registered tools only (the allowlist);
 * each result gets an id and third-party text is wrapped as untrusted
 * data. The answer is then checked: every number and named fact against
 * this turn's results, and the answer rules. A failing answer is rewritten
 * once with the reasons; if it still fails, the results are shown as a
 * table instead. An unchecked answer is never returned. A turn is bounded:
 * at most MAX_ROUNDS model requests, and none may call a tool once the
 * tool-call limit is reached (correction 2026-11-24).
 */

import type Anthropic from "@anthropic-ai/sdk";
import type { WithheldTool } from "../agent-infra/withholding.ts";
import type { ModelClient } from "../research/agent/runtime.ts";
import { checkFaithfulness, type Faithfulness } from "./faithful.ts";
import { ASSISTANT_MODEL, ASSISTANT_PROMPT_VERSION } from "./prompt.ts";
import { executor } from "./execute.ts";
import { MAX_ROUNDS, request } from "./request.ts";
import type { AssistantTool, ToolContext } from "./registry.ts";
import { refusalFor, ruleProblems } from "./rules.ts";
import { resultsTable, type Sourced } from "./table.ts";

export interface Focus {
  gameIds: string[];
  note: string | null;
}
export interface Answer {
  mode: "model" | "regenerated" | "table" | "refusal" | "error";
  text: string;
  sources: (Sourced & { input: unknown })[];
  /** `rewriteReasons`: why the first answer was not shown (empty when it was) */
  checks: {
    faithfulness: Faithfulness | null;
    rules: string[];
    rewriteReasons?: string[];
    /** Set on the new loop alone: what the model was not given, by tool. Its presence marks the turn as screened. */
    withheld?: WithheldTool[];
    /** D-205: written while the founder's overrides were on, so it may hold what they opened. */
    founderOverrides?: true;
  };
  /** The results shown to the operator that the model was given only a view of. */
  unread?: string[];
  focus: Focus;
  model: string;
  promptVersion: string;
}

const textOf = (m: Anthropic.Message) =>
  m.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n")
    .trim();

/** Shown when the model itself declines a request. */
export const MODEL_REFUSED =
  "I can't help with that request. I can answer questions about Mantua's games, prices, calls and your paper portfolio.";

/** What a failing answer is sent back with. */
export const rewriteMessage = (problems: readonly string[]) =>
  `[Mantua check] Your answer was not shown: ${problems.join("; ")}. Rewrite it using only values in this turn's tool results, and keep to the answer rules. Answer the user directly; don't mention this check.`;

/** The tools that returned data (an error result holds no opportunities or portfolio figures). */
export const answeredBy = (sources: readonly Sourced[]) =>
  sources
    .filter((s) => !(s.data && typeof s.data === "object" && "error" in s.data))
    .map((s) => s.tool);

/**
 * @param message the user's message
 * @param history earlier turns of this conversation, as text
 * @param focus the conversation's session context
 * @param client the model client
 * @param tools the registered tools
 * @param ctx what tools read with (database, now, the default paper account)
 */
export async function converse(
  message: string,
  history: readonly { role: "user" | "assistant"; text: string }[],
  focus: Focus,
  client: ModelClient,
  tools: readonly AssistantTool[],
  ctx: ToolContext,
): Promise<Answer> {
  const base = { model: ASSISTANT_MODEL, promptVersion: ASSISTANT_PROMPT_VERSION };
  const refusal = refusalFor(message);
  if (refusal)
    return {
      ...base,
      mode: "refusal",
      text: refusal.text,
      sources: [],
      checks: { faithfulness: null, rules: [] },
      focus,
    };
  const byName = new Map(tools.map((t) => [t.name, t]));
  const sources: Answer["sources"] = [];
  const next = { ...focus, gameIds: [...focus.gameIds] };
  const messages: Anthropic.MessageParam[] = [
    ...history.map((h) => ({ role: h.role, content: h.text })),
    { role: "user", content: message },
  ];
  const run = executor(byName, ctx, sources, next);
  let problems: string[] = [];
  let rewriteReasons: string[] = [];
  let rounds = 0;
  turn: for (let attempt = 0; attempt < 2; attempt += 1) {
    for (;;) {
      if ((rounds += 1) > MAX_ROUNDS) {
        problems = [...problems, `no answer within ${String(MAX_ROUNDS)} model rounds`];
        break turn;
      }
      // the turn's starting focus, not `next`: a changed system invalidates the turn's thinking blocks
      const res = await client.create(request(focus, messages, tools, sources.length));
      if (res.stop_reason === "refusal")
        return {
          ...base,
          mode: "refusal",
          text: MODEL_REFUSED,
          sources,
          checks: { faithfulness: null, rules: [] },
          focus: next,
        };
      messages.push({ role: "assistant", content: res.content });
      const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (calls.length === 0) {
        const text = textOf(res);
        const faithfulness = checkFaithfulness(
          text,
          sources.map((s) => s.data),
        );
        problems = [
          ...faithfulness.unsupported.map((u) => `not in any tool result: ${u.text}`),
          ...ruleProblems(text, answeredBy(sources)),
        ];
        if (problems.length === 0)
          return {
            ...base,
            mode: attempt === 0 ? "model" : "regenerated",
            text,
            sources,
            checks: { faithfulness, rules: [], rewriteReasons },
            focus: next,
          };
        if (attempt === 0) rewriteReasons = problems;
        messages.push({
          role: "user",
          content: rewriteMessage(problems),
        });
        break;
      }
      messages.push({ role: "user", content: await Promise.all(calls.map(run)) });
    }
  }
  return {
    ...base,
    mode: "table",
    text: resultsTable(sources),
    sources,
    checks: { faithfulness: null, rules: problems, rewriteReasons },
    focus: next,
  };
}
