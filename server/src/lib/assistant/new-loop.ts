/**
 * The ops assistant on the shared agent infrastructure (capability plan
 * B4), used only while the agent switch is on. The turn is `runTurn`
 * (`agent-infra/tool-loop.ts`); this file supplies what is the
 * assistant's own: its prompt, its tools as they are, its answer check and
 * rewrite, its refusals and its results table. `runtime.ts` keeps the
 * existing loop, which serves every request while the switch is off.
 *
 * Every tool of the allowlist is carried over by the same few lines, so
 * one added to `tools.ts` needs no change here.
 *
 * What the model may read is decided by the rights gate, which always
 * enforces on this path, whatever `INFERENCE_GATE` says. The operator is
 * told which tools were read, and sees the results themselves only when an
 * answer fails its check and the table is shown in its place. What an
 * action did is always told in Mantua's own words (`actions-line.ts`): the
 * model is given only a receipt for it. Three things the gate cannot see are kept from the model here:
 *
 *  - an answer in the history that was written from a source not cleared,
 *    and every answer after it (the history is plain text);
 *  - a game in focus that came from such an answer;
 *  - the words of a failing answer, once anything was withheld.
 *
 * The system text and the tool list are the same on every round of a turn:
 * the provider ties the model's thinking to them, and may refuse a request
 * in which either has changed.
 */

import { createGatedModel, type GatedModel } from "../agent-infra/gated-model.ts";
import { MODEL_NAME } from "../agent-infra/model-prices.ts";
import {
  type NeutralTool,
  runTurn,
  type TraceEntry,
  type TurnOptions,
} from "../agent-infra/tool-loop.ts";
import type { UsageRecorder } from "../agent-infra/usage-recorder.ts";
import { deniedSources, type Violation, WITHHELD_TEXT } from "../inference-gate/gate.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { logger } from "../logger.ts";
import { actionsLine, keptOf } from "./actions-line.ts";
import {
  errorText,
  GAME_ID,
  MAX_RESULT_CHARS,
  MAX_TOOL_CALLS,
  oneAtATime,
  tooLarge,
  withInput,
} from "./execute.ts";
import { checkFaithfulness } from "./faithful.ts";
import { assistantProvider, DESTINATION, type StoppableClient } from "./model-provider.ts";
import { ASSISTANT_MODEL, ASSISTANT_PROMPT_VERSION, focusLine, SYSTEM } from "./prompt.ts";
import type { AssistantTool, ToolContext } from "./registry.ts";
import { MAX_ROUNDS } from "./request.ts";
import { refusalFor, ruleProblems } from "./rules.ts";
import { type Answer, answeredBy, type Focus, MODEL_REFUSED, rewriteMessage } from "./runtime.ts";
import { resultsTable } from "./table.ts";
import { ACTION_TOOL_NAMES } from "./tools.ts";

/** Longer than a run of queries that each reach the database's own limit; well inside the function's 300 s. */
export const TOOL_TIMEOUT_MS = 120_000;
/**
 * A request's whole time, from when it is received. The function is ended at
 * 300 seconds (`vercel.json`): the rest is for storing the turn and its usage.
 */
export const TURN_TIMEOUT_MS = 240_000;
const AUTHORIZE_TIMEOUT_MS = 5_000;
const MAX_OUTPUT_TOKENS = 16_000;
/** In place of the table when no tool returned anything. */
export const NOTHING_TO_SHOW =
  "The answer could not be checked against Mantua's data, so it is not shown. No tool returned any data in this request.";

export type HistoryItem = { role: "user" | "assistant"; text: string };
/** What the model is told of the conversation so far. */
export interface Told {
  history: HistoryItem[];
  focus: Focus;
}

/**
 * @param turns every earlier turn, oldest first, with the tools it read
 *   (null: not known, taken as not cleared)
 * @param keep how many of the latest turns are told
 * @param focus the conversation's focus
 */
export function toldOf(
  turns: readonly { message: string; answer: string; tools: readonly string[] | null }[],
  keep: number,
  focus: Focus,
  message: string,
): Told {
  const notCleared = (tools: readonly string[] | null) =>
    tools === null || tools.some((n) => deniedSources(n, DESTINATION).length > 0);
  const first = turns.findIndex((t) => notCleared(t.tools));
  const tainted = first >= 0;
  const screened = turns.map((t, i) => ({
    message: t.message,
    answer: tainted && i >= first ? WITHHELD_TEXT : t.answer,
  }));
  const recent = keep > 0 ? screened.slice(-keep) : [];
  const typed = [...recent.map((t) => t.message), message].join("\n");
  return {
    history: recent.flatMap((t) => [
      { role: "user" as const, text: t.message },
      // A blank message would make the provider refuse the whole request.
      ...(t.answer.trim().length > 0 ? [{ role: "assistant" as const, text: t.answer }] : []),
    ]),
    focus: {
      gameIds: focus.gameIds.filter((id) => !tainted || typed.includes(id)),
      note: tainted ? null : focus.note,
    },
  };
}

/** The model a turn runs on: every request screened by the rights gate, every call recorded. */
export const assistantModel = (client: StoppableClient, usage: UsageRecorder): GatedModel =>
  createGatedModel({ primary: assistantProvider(client), usage });

/**
 * The approvals of one operator request: each action tool of the
 * allowlist may run once for one input, and the same call again is
 * refused. The operator's authorization (`requireOpsAuth`) is the
 * caller's, checked before it makes this; nothing here grants it. A paper
 * order is still confirmed by the user in the preview screen.
 */
export function operatorApprovals(): NonNullable<TurnOptions["authorizeAction"]> {
  const spent = new Set<string>();
  return ({ tool, input }) => {
    if (!(ACTION_TOOL_NAMES as readonly string[]).includes(tool)) return false;
    // The input as its schema wrote it: defaults filled in, fields in one order.
    const call = JSON.stringify([tool, input]);
    if (spent.has(call)) return false;
    spent.add(call);
    return true;
  };
}

/**
 * A tool as the shared loop takes it, run as `execute.ts` runs it: one at
 * a time in the process, a failure or an oversized result as an error, and
 * each result with the input it was read with.
 */
function neutral(t: AssistantTool, ctx: ToolContext, focus: Focus, limitMs: number): NeutralTool {
  const read = async (input: unknown): Promise<unknown> => {
    let result: unknown;
    try {
      result = await t.run(input, ctx);
    } catch (e) {
      result = { error: errorText(e) };
    }
    const chars = JSON.stringify(result ?? null).length;
    if (chars <= MAX_RESULT_CHARS) return withInput(input, result);
    // An action whose result is too large did run, and the operator needs its link.
    return withInput(input, {
      ...tooLarge(chars),
      ...(t.kind === "action" ? keptOf(result) : {}),
    });
  };
  return {
    name: t.name,
    description: t.description,
    kind: t.kind,
    input: t.input,
    external: t.external,
    // The provenance table decides; the assistant's tools make no claim of their own.
    ...(sourcesOfTool(t.name)?.length === 0 ? { ownRecords: true as const } : {}),
    run: (input, { resultId, signal }) => {
      const asked = JSON.stringify(input);
      const games = asked.match(GAME_ID) ?? [];
      if (games.length) focus.gameIds = [...new Set(games)];
      return oneAtATime(async () => {
        // Its time ran out while it waited: the model was told it did not run in time.
        if (signal.aborted) return null;
        ctx.trace?.(`${resultId} ${t.name} ${asked}`);
        // A call past its time keeps its place, so two large reads are not held
        // side by side, but only as long again: one that never ends must not
        // stop every later call.
        let release: NodeJS.Timeout | undefined;
        const released = new Promise<null>((resolve) => {
          release = setTimeout(() => {
            resolve(null);
          }, 2 * limitMs);
        });
        try {
          return await Promise.race([read(input), released]);
        } finally {
          clearTimeout(release);
        }
      });
    },
  };
}

/** The tools whose results, or some of them, the model was not given. */
const withheldTools = (withheld: readonly Violation[]): Set<string | null> =>
  new Set(
    withheld
      .filter((v) => v.kind === "tool_result" || v.kind === "derived_result")
      .map((v) => v.tool),
  );

const sourcesOf = (trace: readonly TraceEntry[]): Answer["sources"] =>
  trace.map((t) => ({ resultId: t.resultId, tool: t.tool, data: t.output, input: t.input }));

export interface NewLoopOptions {
  model: GatedModel;
  /** Absent: no action tool runs. */
  authorizeAction?: TurnOptions["authorizeAction"];
  toolTimeoutMs?: number;
  authorizeTimeoutMs?: number;
  /** The whole turn. Absent: no limit. */
  turnTimeoutMs?: number;
}

/**
 * One chat turn, as `converse` in `runtime.ts` answers it.
 * @param told what the model is told of the conversation (`toldOf`)
 * @param focus the conversation's focus, kept and returned whole
 * @throws when there is no answer to keep: the provider failed or its
 *   reply could not be used. The message is for the operator, and names
 *   the actions that had been carried out.
 */
export async function converseOnNewLoop(
  message: string,
  told: Told,
  focus: Focus,
  tools: readonly AssistantTool[],
  ctx: ToolContext,
  opts: NewLoopOptions,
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
  const next: Focus = { ...focus, gameIds: [...focus.gameIds] };
  const limitMs = opts.toolTimeoutMs ?? TOOL_TIMEOUT_MS;
  /** Why the last answer failed its check, and why the first one did. */
  let failed: string[] = [];
  let rewriteReasons: string[] = [];
  const turn = await runTurn({
    model: opts.model,
    tools: tools.map((t) => neutral(t, ctx, next, limitMs)),
    system: SYSTEM,
    context: focusLine(told.focus),
    message,
    history: told.history.map((h) => ({ role: h.role, content: h.text })),
    maxRounds: MAX_ROUNDS,
    maxToolCalls: MAX_TOOL_CALLS,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    toolTimeoutMs: limitMs,
    authorizeTimeoutMs: opts.authorizeTimeoutMs ?? AUTHORIZE_TIMEOUT_MS,
    ...(opts.turnTimeoutMs === undefined ? {} : { turnTimeoutMs: opts.turnTimeoutMs }),
    sameToolsOnRewrite: true,
    ...(opts.authorizeAction ? { authorizeAction: opts.authorizeAction } : {}),
    checkAnswer: (text, trace, withheld) => {
      // A result the model was not given supports nothing it says, and asks nothing of it.
      const unread = withheldTools(withheld);
      const read = sourcesOf(trace).filter((s) => !unread.has(s.tool));
      const faithfulness = checkFaithfulness(
        text,
        read.map((s) => s.data),
      );
      failed = [
        ...faithfulness.unsupported.map((u) => `not in any tool result: ${u.text}`),
        ...ruleProblems(text, answeredBy(read)),
      ];
      return { problems: failed, faithfulness };
    },
    rewriteRequest: (problems, withheld) => {
      failed = [...problems];
      if (rewriteReasons.length === 0) rewriteReasons = failed;
      return rewriteMessage(
        withheld.length === 0
          ? problems
          : [`${String(problems.length)} thing(s) in it could not be checked or broke a rule`],
      );
    },
  });
  if (turn.model !== null && turn.model !== ASSISTANT_MODEL)
    logger.warn(
      { model: MODEL_NAME.test(turn.model) ? turn.model : "unreadable", asked: ASSISTANT_MODEL },
      "assistant: the model answered under another name; check that its price is listed",
    );
  const sources = sourcesOf(turn.trace);
  const line = actionsLine(sources);
  /** Mantua's own words come last, whatever the answer is or says. */
  const withLine = (text: string) => (line === null ? text : `${text}\n\n${line}`);
  switch (turn.end) {
    case "answered":
      return {
        ...base,
        mode: turn.mode === "regenerated" ? "regenerated" : "model",
        text: withLine(turn.text),
        sources,
        checks: { faithfulness: turn.faithfulness, rules: [], rewriteReasons },
        focus: next,
      };
    case "model_refused":
      return {
        ...base,
        mode: "refusal",
        text: withLine(MODEL_REFUSED),
        sources,
        checks: { faithfulness: null, rules: [] },
        focus: next,
      };
    case "not_checked":
    case "round_limit":
    case "cut_off":
    case "time_limit":
      return {
        ...base,
        mode: "table",
        text: withLine(
          (turn.end === "time_limit" ? "This request ran out of time. " : "") +
            (sources.length > 0 ? resultsTable(sources) : NOTHING_TO_SHOW),
        ),
        sources,
        checks: {
          faithfulness: null,
          rules: turn.end === "not_checked" ? failed : [...failed, ...turn.problems.slice(-1)],
          rewriteReasons,
        },
        focus: next,
      };
    default:
      logger.warn(
        // The last problem is a fixed text; an earlier one can quote a failing answer.
        { end: turn.end, problem: turn.problems.at(-1), attempts: turn.attempts },
        "assistant: a turn ended without an answer",
      );
      throw new Error(withLine(turn.message));
  }
}
