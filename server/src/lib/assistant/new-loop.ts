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
 * enforces on this path, whatever `INFERENCE_GATE` says. Of a result it may
 * not read whole, the model gets a view: a fixed notice and Mantua's own
 * fields (`model-views.ts`). The operator is shown every such result itself,
 * beside the answer (`Answer.unread`). What an
 * action did is always told in Mantua's own words (`actions-line.ts`). Three things the gate cannot see are kept from the model here:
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

import { z } from "zod";
import { createGatedModel, type GatedModel } from "../agent-infra/gated-model.ts";
import { MODEL_NAME } from "../agent-infra/model-prices.ts";
import {
  type NeutralTool,
  runTurn,
  type TraceEntry,
  type TurnOptions,
} from "../agent-infra/tool-loop.ts";
import type { UsageRecorder } from "../agent-infra/usage-recorder.ts";
import { withheldSummary } from "../agent-infra/withholding.ts";
import { founderOverridesOn } from "../data-sources/rights-registry.ts";
import { deniedSources, type Violation, WITHHELD_TEXT } from "../inference-gate/gate.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { logger } from "../logger.ts";
import { actionsLine, keptOf, toldAnswer } from "./actions-line.ts";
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
import { findContractTool, Handles, ID_FIELDS, notFound } from "./find-contract.ts";
import { ownFieldsOf } from "./model-views.ts";
import { problemHints } from "./problem-hints.ts";
import { ASSISTANT_MODEL, focusLine, GATED_PROMPT_VERSION, GATED_SYSTEM } from "./prompt.ts";
import { KNOWN_TEAM_NAMES } from "../sports/nfl-team-words.ts";
import { type AssistantTool, toApi, type ToolContext } from "./registry.ts";
import { MAX_ROUNDS } from "./request.ts";
import { OPPORTUNITY_TOOLS, refusalFor, ruleProblems } from "./rules.ts";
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
  turns: readonly {
    message: string;
    answer: string;
    tools: readonly string[] | null;
    /** The answer was written on this loop, from what the gate let through. */
    screened?: boolean;
  }[],
  keep: number,
  focus: Focus,
  message: string,
): Told {
  const notCleared = (tools: readonly string[] | null) =>
    tools === null || tools.some((n) => deniedSources(n, DESTINATION).length > 0);
  const first = turns.findIndex((t) => t.screened !== true && notCleared(t.tools));
  const tainted = first >= 0;
  /** The focus is kept from every tool's input, so an uncleared read anywhere marks it. */
  const focusMarked = turns.some((t) => notCleared(t.tools));
  const screened = turns.map((t, i) => ({
    message: t.message,
    answer: tainted && i >= first && t.screened !== true ? WITHHELD_TEXT : toldAnswer(t.answer),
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
      gameIds: focus.gameIds.filter((id) => !focusMarked || typed.includes(id)),
      note: focusMarked ? null : focus.note,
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
  return ({ tool, input, written }) => {
    if (!(ACTION_TOOL_NAMES as readonly string[]).includes(tool)) return false;
    // The input as its schema wrote it: defaults filled in, fields in one order.
    // An id is taken as the model wrote it: a refusal because two stand-ins are
    // one game would tell the model that they are.
    const asked = objectOf(written) as Record<string, unknown>;
    const call = JSON.stringify([
      tool,
      Object.fromEntries(
        Object.entries(objectOf(input)).map(([k, v]: [string, unknown]) => [
          k,
          ID_FIELDS.has(k) ? (asked[k] ?? v) : v,
        ]),
      ),
    ]);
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
function neutral(
  t: AssistantTool,
  ctx: ToolContext,
  focus: Focus,
  limitMs: number,
  handles: Handles,
): NeutralTool {
  const read = async (input: unknown, broke: () => void): Promise<unknown> => {
    let result: unknown;
    try {
      result = notFound(input) ?? (await t.run(input, ctx));
    } catch (e) {
      broke();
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
    // The real id takes the stand-in's place before the schema reads it.
    input: z.preprocess(handles.resolve, t.input),
    inputSchema: toApi(t).input_schema,
    external: t.external,
    // The provenance table decides; the assistant's tools make no claim of their own.
    ...(sourcesOfTool(t.name)?.length === 0 ? { ownRecords: true as const } : {}),
    run: (input, { resultId, signal, broke, unsaid }) => {
      if (t.kind === "action" && onGame(t.name, input)) unsaid();
      const asked = JSON.stringify(input);
      const games = asked.match(GAME_ID) ?? [];
      if (games.length && !notFound(input)) focus.gameIds = [...new Set(games)];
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
          return await Promise.race([read(input, broke), released]);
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

/** Whether an action rests on a game or a contract: a decision step does through its decision, named or not. */
const onGame = (tool: string, input: unknown): boolean =>
  tool === "decision_step" ||
  Object.entries(objectOf(input)).some(([k, v]) => ID_FIELDS.has(k) && typeof v === "string");

const objectOf = (v: unknown): object => (v !== null && typeof v === "object" ? v : {});
const STAND_IN = /\b(?:game|contract)-\d+\b/i;
/** An input as evidence: what the user asked with, less the ids put in place of stand-ins. */
const withoutIds = (input: unknown): unknown => {
  if (Array.isArray(input)) return input.map(withoutIds);
  if (input === null || typeof input !== "object") return input;
  return Object.fromEntries(
    Object.entries(input)
      .filter(([k]) => !ID_FIELDS.has(k))
      .map(([k, v]) => [k, withoutIds(v)]),
  );
};

const sourcesOf = (trace: readonly TraceEntry[]): Answer["sources"] =>
  trace.map((t) => ({ resultId: t.resultId, tool: t.tool, data: t.output, input: t.input }));

export interface NewLoopOptions {
  /** Finds the user's game; the evaluation hands in one that reads no database. */
  finder?: typeof findContractTool;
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
  const base = { model: ASSISTANT_MODEL, promptVersion: GATED_PROMPT_VERSION };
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
  const handles = new Handles();
  const limitMs = opts.toolTimeoutMs ?? TOOL_TIMEOUT_MS;
  /** Why the last answer failed its check, and why the first one did. */
  let failed: string[] = [];
  let rewriteReasons: string[] = [];
  /** Something was not given to the model, so a failing answer is not quoted back to it. */
  let partly = false;
  let acted = false;
  let hints: string[] = [];
  const turn = await runTurn({
    model: opts.model,
    tools: [(opts.finder ?? findContractTool)(handles), ...tools].map((t) =>
      neutral(t, { ...ctx, viewsOnly: true }, next, limitMs, handles),
    ),
    system: GATED_SYSTEM,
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
    ownFields: ({ tool, output }) => {
      if ((ACTION_TOOL_NAMES as readonly string[]).includes(tool)) acted = true;
      // After an action the list of decisions would say whether it made one.
      return tool === "decisions" && acted ? undefined : ownFieldsOf(tool, output, ctx.now);
    },
    checkAnswer: (text, trace, withheld) => {
      // A result the model was not given supports nothing it says, and asks nothing of it.
      const unread = withheldTools(withheld);
      const whole = trace.filter((t) => t.given === undefined && !unread.has(t.tool));
      const read = sourcesOf(whole);
      partly = whole.length < trace.length;
      const views = trace.flatMap((t) => (t.given === undefined ? [] : [{ ...t, given: t.given }]));
      const faithfulness = checkFaithfulness(text, [
        ...read.map((s) => s.data),
        ...views.map((v) => ({ input: withoutIds(v.input), ...objectOf(v.given.data) })),
        // The full name of a team is Mantua's own list's: a result can hold its code alone.
        KNOWN_TEAM_NAMES,
      ]);
      // The labels a result's subject asks for hold for a view as well; a call it was not given does not.
      const about = views.map((v) => v.tool).filter((t) => !OPPORTUNITY_TOOLS.has(t));
      const rules = [
        ...ruleProblems(text, [...answeredBy(read), ...about]),
        ...(STAND_IN.test(text) ? ["a stand-in id is written in the answer"] : []),
      ];
      hints = problemHints(faithfulness, rules);
      failed = [
        ...faithfulness.unsupported.map((u) => `not in any tool result: ${u.text}`),
        ...rules,
      ];
      return { problems: failed, faithfulness };
    },
    rewriteRequest: (problems, withheld) => {
      failed = [...problems];
      if (rewriteReasons.length === 0) rewriteReasons = failed;
      return rewriteMessage(
        withheld.length === 0 && !partly
          ? problems
          : hints.length > 0
            ? hints
            : ["it could not be checked"],
      );
    },
  });
  if (turn.model !== null && turn.model !== ASSISTANT_MODEL)
    logger.warn(
      { model: MODEL_NAME.test(turn.model) ? turn.model : "unreadable", asked: ASSISTANT_MODEL },
      "assistant: the model answered under another name; check that its price is listed",
    );
  const sources = sourcesOf(turn.trace);
  const withheld = withheldSummary(turn.viewed);
  // The whole turn is marked, not its own reads alone: it may restate an earlier marked answer.
  const marked = founderOverridesOn() ? { founderOverrides: true as const } : {};
  const unread = turn.viewed.map((v) => v.resultId);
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
        checks: { faithfulness: turn.faithfulness, rules: [], rewriteReasons, withheld, ...marked },
        unread,
        focus: next,
      };
    case "model_refused":
      return {
        ...base,
        mode: "refusal",
        text: withLine(MODEL_REFUSED),
        sources,
        checks: { faithfulness: null, rules: [], withheld, ...marked },
        unread,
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
          withheld,
          ...marked,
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
