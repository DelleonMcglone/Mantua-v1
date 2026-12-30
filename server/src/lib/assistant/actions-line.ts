/**
 * B4 — Mantua's own line on the actions of a turn. The model may not be
 * given an action's result, so it cannot be relied on to say what was done.
 * The operator reads this after every answer, table, refusal and error.
 */

import { ACTION_TIMED_OUT } from "../agent-infra/tool-loop.ts";
import type { Sourced } from "./table.ts";
import type { ACTION_TOOL_NAMES } from "./tools.ts";

type ActionTool = (typeof ACTION_TOOL_NAMES)[number];
type Fields = Record<string, unknown>;
const WORDS: Readonly<Record<ActionTool, string>> = {
  create_preview: "trade preview",
  start_paper_order: "paper order",
  open_decision: "decision",
  decision_step: "decision step",
};
const isAction = (tool: string): tool is ActionTool => Object.hasOwn(WORDS, tool);
const fieldsOf = (v: unknown): Fields => (v !== null && typeof v === "object" ? (v as Fields) : {});

/**
 * An error of the tool's own, or of the module a decision step ran: that one
 * is inside the step's result, beside a link, and the step counts as run.
 */
const failed = (d: Fields): boolean =>
  [d["error"], fieldsOf(d["result"])["error"]].some((e) => e !== undefined && e !== null);

/**
 * @param result an action's result that is too large to keep
 * @returns what is kept of it beside the error about its size: that it ran, and its link
 */
export function keptOf(result: unknown): Fields {
  const d = fieldsOf(result);
  return {
    ...(failed(d) ? {} : { ran: true }),
    ...Object.fromEntries(
      ["confirmIn", "openIn"].filter((k) => typeof d[k] === "string").map((k) => [k, d[k]]),
    ),
  };
}

function name(tool: ActionTool, input: unknown): string {
  const kind = fieldsOf(input)["kind"];
  if (tool !== "decision_step" || typeof kind !== "string") return WORDS[tool];
  return `decision step "${kind}"${kind === "preview" ? ", which makes a trade preview" : ""}`;
}

function outcome(tool: ActionTool, d: Fields): string {
  const link = d["confirmIn"] ?? d["openIn"];
  const open = typeof link === "string" ? `, open ${link}` : "";
  const late = d["error"] === ACTION_TIMED_OUT;
  // It only reads: the order is placed by the operator, on the preview's own page.
  if (tool === "start_paper_order") {
    if (late) return "did not finish in time, and nothing was placed";
    return failed(d) ? "not ready, and nothing was placed" : `ready for you to confirm${open}`;
  }
  if (late) return "did not finish in time and may still take effect";
  if (d["ran"] === true) return `done, but its result was too large to show${open}`;
  if (failed(d)) return `reported an error and may be partly done${open}`;
  if (typeof d["refused"] === "string") return "was not done, its own checks refused it";
  return `done${open}`;
}

/** @returns the line, or null when no action tool was run */
export function actionsLine(sources: readonly (Sourced & { input: unknown })[]): string | null {
  const done = sources.flatMap((s) =>
    isAction(s.tool)
      ? [`${name(s.tool, s.input)} (${s.resultId}): ${outcome(s.tool, fieldsOf(s.data))}`]
      : [],
  );
  if (done.length === 0) return null;
  return `Actions in this request: ${done.join("; ")}. Check these before you ask for one again.`;
}

const TOLD = /\n\nActions in this request: ([^\n]*)$/;

/**
 * An earlier answer as the model is told it. How an action ended can say
 * that a game or contract was found or was not, so only what was asked for
 * is told. The operator's own copy keeps the whole line.
 */
export const toldAnswer = (answer: string): string =>
  answer.replace(TOLD, (_, line: string) => {
    const asked = line.match(/[a-z][^:;]*? \(R\d+\)(?=:)/g) ?? [];
    return `\n\nActions asked for in that request: ${asked.join("; ")}. The user's screen says how each ended.`;
  });
