/**
 * B4 — Mantua's own line on the actions of a turn. The model may not be
 * given an action's result, so it cannot be relied on to say what was done.
 * The operator reads this after every answer, table, refusal and error.
 */

import { ACTION_TIMED_OUT } from "../agent-infra/tool-loop.ts";
import type { Sourced } from "./table.ts";
import type { ACTION_TOOL_NAMES } from "./tools.ts";

const WORDS: Readonly<Record<(typeof ACTION_TOOL_NAMES)[number], string>> = {
  create_preview: "trade preview",
  start_paper_order: "paper order, for you to confirm",
  open_decision: "decision",
  decision_step: "decision step",
};
const isAction = (tool: string): tool is keyof typeof WORDS => Object.hasOwn(WORDS, tool);

function outcome(data: unknown): string {
  const d = (data ?? {}) as Record<string, unknown>;
  if (d["error"] === ACTION_TIMED_OUT) return "did not finish in time and may still take effect";
  if (d["error"] !== undefined) return "reported an error and may be partly done";
  if (typeof d["refused"] === "string") return "was not done, its own checks refused it";
  const link = d["confirmIn"] ?? d["openIn"];
  return typeof link === "string" ? `done, open ${link}` : "done";
}

/** @returns the line, or null when no action tool was run */
export function actionsLine(sources: readonly Sourced[]): string | null {
  const done = sources.flatMap((s) =>
    isAction(s.tool) ? [`${WORDS[s.tool]} (${s.resultId}): ${outcome(s.data)}`] : [],
  );
  if (done.length === 0) return null;
  return `Actions in this request: ${done.join("; ")}. Check these before you ask for one again.`;
}
