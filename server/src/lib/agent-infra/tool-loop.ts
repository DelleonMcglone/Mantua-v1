/**
 * AGENT-02 — typed tools and one checked turn on the neutral interface.
 * The behaviour follows the analytics assistant's loop (`lib/assistant`):
 * only registered tools run, inputs must pass their zod schema, a tool
 * error is a result, results cross the existing untrusted-data envelope
 * (`wrapExternalResult`) unless a tool is explicitly declared internal,
 * and the final answer is checked by the existing faithfulness check
 * (`checkFaithfulness`) against this turn's tool OUTPUTS. A failing answer
 * is rewritten once; if it still fails it is not shown. Every tool call
 * and result is traced.
 *
 * What is refused, and where (PR #576 review, AI-1, AI-3, AI-5, AI-6,
 * AI-10, AI-13):
 *
 *  - A model response whose tool-call ids are empty, repeated within the
 *    response, or already used earlier in the turn (or in the history) is
 *    refused before it is recorded and before any tool runs. The rights
 *    gate attributes a result to a tool by call id; two calls on one id
 *    would let a restricted result be read as an own-records one.
 *  - A tool list with a duplicate name, or with a name the provenance
 *    table lists as own records that the tool does not itself declare
 *    (`ownRecords: true`), is refused before any request is made. The
 *    declaration grants nothing: the table alone says which tools hold own
 *    records, and a declaration it does not bear out is refused too (F-5).
 *  - An action tool runs only when the caller's `authorizeAction` answers
 *    exactly `true` (absent: never), and never on the rewrite pass, where
 *    action tools are not offered unless `sameToolsOnRewrite` asks. What was authorized is what
 *    runs: the hook and the tool are given one frozen copy of the input
 *    (F-5). When an answer is not shown, the text still lists the actions
 *    that were carried out; `refusedActions` lists those that were not.
 *  - Evidence for the faithfulness check is successful tool outputs only:
 *    not the model's own inputs, and not error results (which echo them).
 *  - A response cut off at the output limit is not an answer.
 *  - A tool's error always crosses the untrusted envelope.
 *
 * What the model is told of a call whose result it may not be given: a call
 * that was not run is answered by the loop's own fixed words
 * (`refusals.ts`), which the rights gate lets through; an action that ran, or
 * may have, by a receipt that holds nothing of its result.
 *
 * Not decided here: the rights gate (`lib/inference-gate`) knows a tool
 * by its name, so a tool that takes a listed name is read as that tool;
 * `kind` is the tool's own word; and no execution gate
 * (`lib/agent/execution-gate.ts`) is wired in: `authorizeAction` is where
 * a caller would put it. Both are outside this directory.
 */

import { z, type ZodType } from "zod";
import { wrapExternalResult } from "../agent/untrusted.ts";
import { checkFaithfulness, type Faithfulness } from "../assistant/faithful.ts";
import { sourcesOfTool } from "../inference-gate/provenance.ts";
import { type Violation, WITHHELD_RECEIPT } from "../inference-gate/gate.ts";
import { modelView } from "../inference-gate/model-view.ts";
import type { Attempt, DestinationPin, GatedFailureCode, GatedModel } from "./gated-model.ts";
import {
  assistantMessage,
  type ContentBlock,
  type ModelResponse,
  type NeutralMessage,
  STOP_REASONS,
  type ThinkingBlock,
  type TextBlock,
  type ToolCall,
  type ToolResultBlock,
  type ToolSpec,
  type ToolUseBlock,
  type Usage,
  USER_MESSAGES,
} from "./provider.ts";
import { noSuchTool, REFUSALS, refusalContent } from "./refusals.ts";

export interface NeutralTool<I = unknown> {
  name: string;
  description: string;
  kind: "read" | "action";
  input: ZodType<I>;
  /** The input as the provider is told it, when it is not to be written from `input`. */
  inputSchema?: Readonly<Record<string, unknown>>;
  /**
   * Whether results cross the untrusted-data envelope. Omitted means
   * wrapped: only an explicit `false` hands a result to the model as it
   * is, and an error is wrapped whatever this says.
   */
  external?: boolean;
  /**
   * Confirms that this tool's results are Mantua's own records. It must
   * agree with the provenance table, which decides: a name the table lists
   * as own records is not registered without it, and any other name is not
   * registered with it.
   */
  ownRecords?: true;
  /** The input is the tool's own copy; for an action tool it is also frozen, and is plain data only. */
  run(input: I, call: ToolRun): Promise<unknown>;
}

/** What a tool is told about the call it is run for. */
export interface ToolRun {
  resultId: string;
  /** Aborted when the call's time is up: the turn has gone on, so work not yet started must not start. */
  signal: AbortSignal;
  /**
   * Called when the read itself broke and its result says so in words. A
   * result that reports nothing was found is not that: with a view, the
   * model is told no difference between it and any other result.
   */
  broke: () => void;
  /**
   * Called by an action whose end would itself say what a source holds. With
   * a view, the model is then told only that the action was asked for.
   */
  unsaid: () => void;
}

/** A tool list that cannot be offered: thrown before any request is made. */
export class ToolRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolRegistrationError";
  }
}

/**
 * @returns the tools by name, each copied once into a frozen record, so
 *   what was checked here is what runs (a getter on the caller's object
 *   is read a single time)
 * @throws ToolRegistrationError on a name that is empty or has surrounding
 *   whitespace, a name used twice, a `kind` that is not exactly "read" or
 *   "action", or an `ownRecords` declaration that does not agree with the
 *   provenance table (missing on a listed name, or made for any other)
 */
export function registerTools(tools: readonly NeutralTool[]): Map<string, NeutralTool> {
  const byName = new Map<string, NeutralTool>();
  for (const given of tools) {
    const name: unknown = given.name;
    const kind: unknown = given.kind;
    const external: unknown = given.external;
    const ownRecords: unknown = given.ownRecords;
    if (typeof name !== "string" || name.length === 0)
      throw new ToolRegistrationError("a tool has no name");
    if (name !== name.trim())
      throw new ToolRegistrationError("a tool's name has surrounding whitespace");
    if (kind !== "read" && kind !== "action")
      throw new ToolRegistrationError(`${name}: a tool's kind is "read" or "action"`);
    if (byName.has(name))
      throw new ToolRegistrationError(`two tools are named ${name}: a name is registered once`);
    const listedAsOwn = sourcesOfTool(name)?.length === 0;
    if (ownRecords !== undefined && !listedAsOwn)
      throw new ToolRegistrationError(
        `${name} declares ownRecords, but the provenance table does not list it as own records`,
      );
    if (listedAsOwn && ownRecords !== true)
      throw new ToolRegistrationError(
        `${name} is an own-records name in the provenance table: a tool takes it only by declaring ownRecords`,
      );
    byName.set(
      name,
      Object.freeze({
        name,
        description: given.description,
        kind,
        input: given.input,
        ...(given.inputSchema === undefined ? {} : { inputSchema: given.inputSchema }),
        // Only an explicit `false` leaves a result unwrapped.
        ...(external === false ? { external: false } : {}),
        run: given.run.bind(given),
      }),
    );
  }
  return byName;
}

/** @returns the tool as any provider is offered it, its schema from zod (as `assistant/registry.ts` builds it) */
export function toToolSpec(t: NeutralTool): ToolSpec {
  const schema = { ...(t.inputSchema ?? z.toJSONSchema(t.input)) };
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
  /** The tool's own result as plain JSON (before the untrusted envelope), or `{ error }`. */
  output: unknown;
  error: boolean;
  /** Whether the model was given the result inside the untrusted envelope. */
  wrapped: boolean;
  /** Whether the tool is an action tool. */
  action: boolean;
  /**
   * Set when the model was given a view in place of the output: the fields in
   * it, `null` when it had none. The output itself was not sent.
   */
  given?: { data: unknown };
}

/** One result the model was given a view of: what was withheld, never the content. */
export interface ViewedResult {
  resultId: string;
  tool: string;
  /** The sources that are not cleared for this destination. */
  sources: string[];
  /** Characters of the result that was not sent. */
  size: number;
}

/** An action tool that ran this turn, whatever became of the answer. */
export interface CompletedAction {
  resultId: string;
  tool: string;
  /** True when the tool reported an error: it may still have acted. */
  error: boolean;
}

/** An action tool the model asked for that did not run, and why. */
export interface RefusedAction {
  tool: string;
  reason: string;
}

/** How a turn ended: an answer that passed its check, or why there is none. */
export type TurnEnd =
  | "answered"
  | "not_checked"
  | "round_limit"
  | "cut_off"
  | "time_limit"
  | "model_refused"
  | "malformed_response"
  | "unexpected_error"
  | GatedFailureCode;

export interface TurnResult {
  mode: "model" | "regenerated" | "withheld" | "error";
  end: TurnEnd;
  /** What the user reads: `message`, and the actions carried out when the answer is not shown. */
  text: string;
  message: string;
  trace: TraceEntry[];
  faithfulness: Faithfulness | null;
  /** Why an answer was rewritten or not shown. */
  problems: string[];
  /** The provider that answered last, and every attempt made. */
  provider: string | null;
  attempts: Attempt[];
  usage: Usage;
  model: string | null;
  /** Every action tool that ran, in order. Never empty when an action ran, in any mode. */
  actions: CompletedAction[];
  /** Every call to an action tool that was refused, in order. */
  refusedActions: RefusedAction[];
  /** Every result the model was given only a view of, in order. */
  viewed: ViewedResult[];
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
  /** System text of this turn alone (`ModelRequest.context`). The same on every round. */
  context?: string;
  /**
   * How long one tool call may take, its approval aside. After it the
   * model reads an error and the turn goes on; the tool's signal is
   * aborted, but work already started cannot be stopped, so an action that
   * ran out of time is listed as carried out with an error. Default: no limit.
   */
  toolTimeoutMs?: number;
  /**
   * How long the whole turn may take. Every model call, approval and tool
   * call is held to the time left, none is started without any, and the turn
   * then ends as `time_limit`, with the actions done by then listed. It can
   * run over by `MODEL_GRACE_MS`. Default: no limit.
   */
  turnTimeoutMs?: number;
  /** Aborted when nobody waits for the answer: the step in progress runs to its own end, no other is started, and the turn ends as `time_limit`. */
  signal?: AbortSignal;
  /** How long `authorizeAction` may take to answer; after it the action does not run. Default: no limit. */
  authorizeTimeoutMs?: number;
  /**
   * Replaces the faithfulness check. It is given the answer, this turn's
   * calls, and what the rights gate withheld from the request the answer
   * was written from. No problems and a verdict: the answer is shown. An
   * empty answer fails before it is asked.
   */
  checkAnswer?: (
    text: string,
    trace: readonly TraceEntry[],
    withheld: readonly Violation[],
  ) => { problems: string[]; faithfulness: Faithfulness | null };
  /**
   * Says what the model is given of a result it may not read whole: Mantua's
   * own fields of it, or undefined for none (`inference-gate/model-view.ts`,
   * which checks them). It is called only for such a result, and the model
   * then reads the view. A throw gives no fields. Absent: no result has a
   * view, and the rights gate withholds it.
   */
  ownFields?: (call: Readonly<{ tool: string; output: unknown; failed: boolean }>) => unknown;
  /**
   * Replaces the message that asks for a rewrite. User text is not
   * screened by the rights gate, so it may quote the answer only when
   * `withheld` is empty.
   */
  rewriteRequest?: (problems: readonly string[], withheld: readonly Violation[]) => string;
  /**
   * Lists the action tools on the rewrite pass as well. They are refused
   * there either way. A provider can tie the model's thinking to the exact
   * tool list, and then a shorter one makes the whole request fail.
   */
  sameToolsOnRewrite?: boolean;
  /**
   * Decides whether an action tool may run for this call. Absent, or
   * anything but `true` (or a promise of it), or a throw: the action does
   * not run. While it has not answered the turn waits, up to
   * `authorizeTimeoutMs`. The call is frozen, and its input is the object
   * the tool is run with. This is where a caller puts its execution gate;
   * the loop holds none.
   *
   * An approval must be single-use: spent by the call it was given for, so
   * a second call is refused until the user approves again. The model may
   * ask for the same action twice, more so when it was not shown the first
   * result, and a hook that always answers `true` runs it twice.
   */
  authorizeAction?: (
    call: Readonly<{ tool: string; input: unknown; written: unknown }>,
  ) => boolean | Promise<boolean>;
}

export const WITHHELD_ANSWER =
  "The answer could not be checked against the data, so it is not shown.";
export const REFUSED_ANSWER = "I can't help with that request.";

/** Shown when a model response cannot be used as it is (for example its tool-call ids). */
export const MALFORMED_RESPONSE_ANSWER = USER_MESSAGES.unknown;
/** The longest answer the faithfulness check is run on (a second bound; the check has its own). */
export const MAX_CHECKED_ANSWER_CHARS = 12_000;

/** Never throws: an action that failed with an unreadable error still has to be recorded. */
export const errorText = (e: unknown): string => {
  try {
    return String(e instanceof Error ? e.message : e);
  } catch {
    return "the tool failed";
  }
};

/** The error result of a tool call that ran out of time. */
export const TOOL_TIMED_OUT = "the tool did not finish in time";
export const ACTION_TIMED_OUT =
  "the action did not finish in time; it may still take effect, so do not repeat it";

/** @returns the work's value, or "late" when `ms` pass first; undefined: no limit. A rejection passes through. */
async function within<T>(work: Promise<T>, ms: number | undefined): Promise<T | "late"> {
  if (ms === undefined) return work;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => {
      resolve("late");
    }, ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A model call that has not ended this long after the turn's time is left behind. */
export const MODEL_GRACE_MS = 3_000;
/** A timer can fire a little early: with this little left, the time is up. */
const TIME_UP_MS = 20;

/** The error result of a tool whose own result cannot be written as JSON. */
export const UNSERIALIZABLE_RESULT = "the tool's result could not be serialized";

/**
 * @returns the value as plain JSON (a bigint as its decimal string)
 * @throws when the value cannot be written as JSON (a cycle, for example)
 */
export function toJsonSafe(value: unknown): unknown {
  const text = JSON.stringify(value, (_k, v: unknown) =>
    typeof v === "bigint" ? v.toString() : v,
  );
  return (text as string | undefined) === undefined ? null : (JSON.parse(text) as unknown);
}

/**
 * @returns a deeply frozen copy of plain data
 * @throws on anything `Object.freeze` cannot hold still (a Date, a Map, a
 *   class instance, a function)
 */
export function frozenCopy(value: unknown): unknown {
  if (typeof value === "function") throw new TypeError("not plain data");
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    // By index: a method the array carries itself is not trusted.
    const list = value as unknown[];
    return Object.freeze(Array.from({ length: list.length }, (_, i) => frozenCopy(list[i])));
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw new TypeError("not plain data");
  return Object.freeze(
    Object.fromEntries(Object.entries(value).map(([k, v]) => [k, frozenCopy(v)])),
  );
}

/**
 * What the faithfulness check reads: the OUTPUT of each call that
 * succeeded. A call's input is the model's own text, and an error result
 * repeats that input, so neither is evidence for what the answer states.
 */
export const evidenceOf = (trace: readonly TraceEntry[]): unknown[] =>
  trace.flatMap((t) => {
    if (t.error) return [];
    try {
      return [toJsonSafe(t.output)];
    } catch {
      return [];
    }
  });

const reportsError = (output: unknown): boolean => {
  const error: unknown =
    output !== null && typeof output === "object" ? (output as { error?: unknown }).error : null;
  return error !== undefined && error !== null;
};

/** @returns the action tools that ran, from the trace */
export const actionsOf = (trace: readonly TraceEntry[]): CompletedAction[] =>
  trace
    .filter((t) => t.action)
    .map((t) => ({ resultId: t.resultId, tool: t.tool, error: t.error }));

/** @returns the sentence that tells the user which actions were carried out; "" when none were */
export function actionsNotice(actions: readonly CompletedAction[]): string {
  if (actions.length === 0) return "";
  const list = actions
    .map((a) => `${a.tool} (${a.resultId}${a.error ? ", reported an error" : ""})`)
    .join(", ");
  return `These actions were carried out during this request: ${list}.`;
}

/** @returns every `tool_use` id in the messages, and whether the messages are malformed or an id is empty or repeated */
function toolUseIds(messages: readonly NeutralMessage[]): { ids: Set<string>; bad: boolean } {
  const ids = new Set<string>();
  let bad = false;
  for (const m of messages) {
    const content: unknown = (m as { content?: unknown } | null)?.content;
    if (typeof content === "string") continue;
    if (!Array.isArray(content)) {
      bad = true;
      continue;
    }
    for (const b of content as unknown[]) {
      if (b === null || typeof b !== "object") {
        bad = true;
        continue;
      }
      if ((b as { type?: unknown }).type !== "tool_use") continue;
      const id: unknown = (b as { id?: unknown }).id;
      if (typeof id !== "string" || id.length === 0 || ids.has(id)) bad = true;
      else ids.add(id);
    }
  }
  return { ids, bad };
}

/** A model response copied once into plain data: what is checked is what is used. */
export type ResponseSnapshot =
  | { ok: true; response: ModelResponse }
  | { ok: false; problem: string };

/**
 * @returns a copy of the response's ordered blocks, holding the calls
 *   already copied; null when they are not blocks a response can hold, or
 *   do not say the same as its text and its calls
 */
function blocksOf(live: unknown, text: string, calls: readonly ToolCall[]): ContentBlock[] | null {
  const copy = toJsonSafe(live);
  if (!Array.isArray(copy)) return null;
  const out: ContentBlock[] = [];
  const texts: string[] = [];
  let used = 0;
  for (const raw of copy as unknown[]) {
    if (raw === null || typeof raw !== "object") return null;
    const b = raw as Record<string, unknown>;
    if (b["type"] === "text" && typeof b["text"] === "string") {
      texts.push(b["text"]);
      out.push(b as TextBlock);
    } else if (b["type"] === "tool_use") {
      const call = calls.at(used);
      if (call === undefined || b["id"] !== call.id || b["name"] !== call.name) return null;
      used += 1;
      // The input checked is the one sent back.
      out.push({ ...b, input: call.input } as ToolUseBlock);
    } else if (
      (b["type"] === "thinking" &&
        typeof b["thinking"] === "string" &&
        typeof b["signature"] === "string") ||
      (b["type"] === "redacted_thinking" && typeof b["data"] === "string")
    )
      // Every field as it came: the provider checks that it is unchanged.
      out.push(b as ThinkingBlock);
    else return null;
  }
  return used === calls.length && texts.join("\n") === text ? out : null;
}

/**
 * Read a provider's response exactly once. Every later step (the id
 * check, the recorded assistant message, the tool runs) uses the copy, so
 * a response object that changes after it was checked (a call pushed onto
 * the array, a getter that answers differently the second time) changes
 * nothing. Ids and names must be primitive strings; inputs are deep-copied
 * as plain JSON.
 */
export function snapshotResponse(live: unknown): ResponseSnapshot {
  const bad = (problem: string): ResponseSnapshot => ({ ok: false, problem });
  try {
    if (live === null || typeof live !== "object") return bad("the response is not an object");
    const r = live as Record<string, unknown>;
    const text: unknown = r["text"];
    const stop: unknown = r["stop"];
    const model: unknown = r["model"];
    const usage: unknown = r["usage"];
    const liveCalls: unknown = r["toolCalls"];
    const liveBlocks: unknown = r["blocks"];
    if (typeof text !== "string") return bad("the response text is not a string");
    const reason = STOP_REASONS.find((s) => s === stop);
    if (reason === undefined) return bad("the response has no known stop reason");
    if (!Array.isArray(liveCalls)) return bad("the response's tool calls are not a list");
    const count = liveCalls.length;
    const toolCalls: ToolCall[] = [];
    for (let i = 0; i < count; i += 1) {
      const c: unknown = liveCalls[i];
      if (c === null || typeof c !== "object") return bad("a tool call is not an object");
      const id: unknown = (c as { id?: unknown }).id;
      const name: unknown = (c as { name?: unknown }).name;
      const input = toJsonSafe((c as { input?: unknown }).input);
      if (typeof id !== "string" || id.length === 0) return bad("a tool call has no id");
      if (typeof name !== "string" || name.length === 0) return bad("a tool call has no name");
      if (input === null || typeof input !== "object" || Array.isArray(input))
        return bad("a tool call's input is not an object");
      toolCalls.push({ id, name, input: input as Record<string, unknown> });
    }
    const blocks = liveBlocks === undefined ? undefined : blocksOf(liveBlocks, text, toolCalls);
    if (blocks === null) return bad("the response's blocks do not match its text and calls");
    const tokens = (key: string): number => {
      const n: unknown =
        usage !== null && typeof usage === "object"
          ? (usage as Record<string, unknown>)[key]
          : undefined;
      return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0;
    };
    return {
      ok: true,
      response: {
        text,
        toolCalls,
        ...(blocks === undefined ? {} : { blocks }),
        stop: reason,
        usage: { inputTokens: tokens("inputTokens"), outputTokens: tokens("outputTokens") },
        model: typeof model === "string" ? model : "",
      },
    };
  } catch {
    return bad("the response could not be read");
  }
}

/**
 * @returns why a response's tool-call ids cannot be used, or null. An id
 *   must be a non-empty string, appear once in the response, and never
 *   have been used earlier in the turn.
 */
export function toolCallIdProblem(
  calls: readonly ToolCall[],
  used: ReadonlySet<string>,
): string | null {
  const seen = new Set<string>();
  for (const c of calls) {
    const id: unknown = c.id;
    if (typeof id !== "string" || id.length === 0) return "a tool call has no id";
    if (seen.has(id)) return "a tool-call id is repeated within one response";
    if (used.has(id)) return "a tool-call id was already used earlier in the turn";
    seen.add(id);
  }
  return null;
}

/**
 * @returns the result of one checked turn. It rejects only for a tool list
 *   that cannot be offered, before any request is made. Whatever fails
 *   after that is an `error` result, so the actions already carried out
 *   are always listed.
 */
export async function runTurn(opts: TurnOptions): Promise<TurnResult> {
  const maxRounds = opts.maxRounds ?? 12;
  const maxToolCalls = opts.maxToolCalls ?? 16;
  const byName = registerTools(opts.tools);
  const registered = [...byName.values()];
  const specs = registered.map(toToolSpec);
  // The rewrite pass may read again; it may not act.
  const readSpecs = registered.filter((t) => t.kind === "read").map(toToolSpec);
  // The history is copied once into plain data: it is checked here and re-read on every round.
  let historyCopy: NeutralMessage[] = [];
  let historyUnreadable = false;
  try {
    const copied = toJsonSafe(opts.history ?? []);
    if (Array.isArray(copied)) historyCopy = copied as NeutralMessage[];
    else historyUnreadable = true;
  } catch {
    historyUnreadable = true;
  }
  const messages: NeutralMessage[] = [...historyCopy, { role: "user", content: opts.message }];
  const trace: TraceEntry[] = [];
  const attempts: Attempt[] = [];
  const refusedActions: RefusedAction[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let provider: string | null = null;
  let model: string | null = null;
  let problems: string[] = [];
  let pin: DestinationPin | undefined;
  /** What the model was not given in the last request that was answered. */
  let withheld: readonly Violation[] = [];
  /** Actions whose result was replaced by a receipt here, before the gate saw it. */
  const receipts: Violation[] = [];
  const viewed: ViewedResult[] = [];
  const started = performance.now();
  /** Infinity without a limit. */
  const timeLeft = (): number => {
    if (opts.signal?.aborted) return 0;
    return opts.turnTimeoutMs === undefined
      ? Infinity
      : opts.turnTimeoutMs - (performance.now() - started);
  };
  // Written so that a limit that is not a number leaves no time.
  const timeIsUp = (): boolean => !(timeLeft() > TIME_UP_MS);
  /** A step's own limit, or the time left when that is less. */
  const held = (ms: number | undefined): number | undefined => {
    const least = Math.min(ms ?? Infinity, timeLeft());
    return least === Infinity ? undefined : least;
  };
  const done = (
    mode: TurnResult["mode"],
    end: TurnEnd,
    text: string,
    faithfulness: Faithfulness | null = null,
  ): TurnResult => {
    const actions = actionsOf(trace);
    const shown = mode === "model" || mode === "regenerated";
    // An answer that is not shown must not hide that something was done.
    const notice = shown ? "" : actionsNotice(actions);
    return {
      mode,
      end,
      text: notice.length > 0 ? `${text} ${notice}` : text,
      message: text,
      trace,
      faithfulness,
      problems,
      provider,
      attempts,
      usage,
      model,
      actions,
      refusedActions,
      viewed,
    };
  };

  const history = historyUnreadable ? { ids: new Set<string>(), bad: true } : toolUseIds(messages);
  if (history.bad) {
    problems = ["the conversation history is malformed or has an empty or repeated tool-call id"];
    return done("error", "malformed_response", MALFORMED_RESPONSE_ANSWER);
  }
  const usedIds = history.ids;

  const refusal = (call: ToolCall, reason: string): ToolResultBlock => ({
    type: "tool_result",
    tool_use_id: call.id,
    is_error: true,
    content: refusalContent(reason),
  });

  /** Lists the actions of a response none of whose calls is run. */
  const refuseActions = (calls: readonly ToolCall[], reason: string): void => {
    for (const c of calls)
      if (byName.get(c.name)?.kind === "action") refusedActions.push({ tool: c.name, reason });
  };

  const runTool = async (call: ToolCall, rewriting: boolean): Promise<ToolResultBlock> => {
    const tool = byName.get(call.name);
    if (!tool) return refusal(call, noSuchTool(call.name));
    const action = tool.kind === "action";
    const refuse = (reason: string): ToolResultBlock => {
      if (action) refusedActions.push({ tool: tool.name, reason });
      return refusal(call, reason);
    };
    // `call.input` is also in the conversation, where what a tool wrote into
    // it would be read as the model's: the schema and the tool get copies.
    // An action's one frozen copy is authorized, run and traced, so nothing
    // can change it in between. A read tool may write to its own copy, so
    // the trace keeps another.
    let input: unknown;
    let traced: unknown;
    try {
      const parsed = tool.input.safeParse(structuredClone(call.input));
      // An async schema throws here; it is not supported.
      if (!parsed.success) return refuse(REFUSALS.input);
      input = action ? frozenCopy(parsed.data) : structuredClone(parsed.data);
      traced = action ? input : structuredClone(input);
    } catch {
      return refuse(REFUSALS.input);
    }
    // Written so that a limit that is not a number refuses.
    if (!(trace.length < maxToolCalls)) return refuse(REFUSALS.limit);
    if (timeIsUp()) return refuse(REFUSALS.time);
    if (action) {
      if (rewriting) return refuse(REFUSALS.rewriting);
      const asked = Object.freeze({
        tool: tool.name,
        input,
        written: frozenCopy(toJsonSafe(call.input)),
      });
      const allowed = await within(
        Promise.resolve()
          .then(() => opts.authorizeAction?.(asked))
          .then(
            (v: unknown) => v === true,
            () => false,
          ),
        held(opts.authorizeTimeoutMs),
      );
      if (allowed !== true) return refuse(REFUSALS.unauthorized);
    }
    const resultId = `R${String(trace.length + 1)}`;
    const time = new AbortController();
    const told = { broke: false, unsaid: false };
    const settled = await within(
      Promise.resolve()
        .then(() =>
          tool.run(input, {
            resultId,
            signal: time.signal,
            broke: () => {
              told.broke = true;
            },
            unsaid: () => {
              told.unsaid = true;
            },
          }),
        )
        .then(
          (value: unknown) => ({ failed: false, value }),
          (e: unknown) => ({ failed: true, value: { error: errorText(e) } }),
        ),
      held(opts.toolTimeoutMs),
    );
    if (settled === "late") time.abort();
    const ran =
      settled === "late"
        ? { failed: true, value: { error: action ? ACTION_TIMED_OUT : TOOL_TIMED_OUT } }
        : settled;
    // From here to the trace nothing may throw: the tool has run. The result
    // is kept as a plain JSON copy, which the tool holds no reference to; one
    // that cannot be written as JSON is an error result.
    let output: unknown;
    let failed = ran.failed;
    try {
      output = toJsonSafe(ran.value);
    } catch {
      failed = true;
      output = { error: UNSERIALIZABLE_RESULT };
    }
    // Wrapped unless the tool says its results are internal; an error is always wrapped.
    const wrapped = failed || tool.external !== false;
    const entry: TraceEntry = {
      seq: trace.length + 1,
      resultId,
      tool: tool.name,
      input: traced,
      output,
      error: failed,
      wrapped,
      action,
    };
    trace.push(entry);
    const uncleared = opts.model.withholds?.(tool.name, pin?.destination ?? "") ?? [];
    if (opts.ownFields !== undefined && uncleared.length > 0) {
      let own: unknown;
      try {
        own = opts.ownFields({ tool: tool.name, output, failed });
      } catch {
        own = undefined;
      }
      // An action can report its own failure inside a result. A read that does
      // is "shown": what it says may be that its source holds nothing.
      const ended = action
        ? failed || reportsError(output)
          ? "done_with_error"
          : "done"
        : failed || told.broke
          ? "failed"
          : "shown";
      const status = action && told.unsaid ? "asked" : ended;
      const view = modelView(tool.name, resultId, status, own);
      entry.given = { data: view.data ?? null };
      viewed.push({
        resultId,
        tool: tool.name,
        sources: uncleared,
        size: JSON.stringify(output).length,
      });
      return { type: "tool_result", tool_use_id: call.id, content: view.content };
    }
    // An action the model may not read the result of: it is told that the call
    // was made, not that something is "not available", which invites a repeat.
    const denied = action ? uncleared : [];
    if (denied.length > 0) {
      receipts.push({
        kind: "tool_result",
        tool: tool.name,
        sources: denied,
        size: JSON.stringify(output).length,
      });
      return { type: "tool_result", tool_use_id: call.id, content: WITHHELD_RECEIPT };
    }
    return {
      type: "tool_result",
      tool_use_id: call.id,
      ...(failed ? { is_error: true } : {}),
      content: JSON.stringify({
        resultId,
        data: wrapped ? wrapExternalResult(tool.name, output) : output,
      }),
    };
  };

  /** Why the final text cannot be shown as it is; the faithfulness verdict when it was checked. */
  const checkAnswer = (text: string): { found: string[]; faithfulness: Faithfulness | null } => {
    if (text.length === 0) return { found: ["empty answer"], faithfulness: null };
    if (opts.checkAnswer) {
      const { problems: found, faithfulness } = opts.checkAnswer(text, trace, withheld);
      return { found, faithfulness };
    }
    if (text.length > MAX_CHECKED_ANSWER_CHARS)
      return { found: ["the answer is too long to check"], faithfulness: null };
    const faithfulness = checkFaithfulness(text, evidenceOf(trace));
    return {
      found: faithfulness.unsupported.map((u) => `not in any tool result: ${u.text}`),
      faithfulness,
    };
  };

  const answer = async (): Promise<TurnResult> => {
    let rounds = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const rewriting = attempt > 0;
      for (;;) {
        rounds += 1;
        // Written so that a limit that is not a number ends the turn.
        if (!(rounds <= maxRounds)) {
          problems = [...problems, `no answer within ${String(maxRounds)} model rounds`];
          return done("withheld", "round_limit", WITHHELD_ANSWER);
        }
        const outOfTime = (): TurnResult => {
          problems = [...problems, "the turn ran out of time"];
          return done("withheld", "time_limit", WITHHELD_ANSWER);
        };
        if (timeIsUp()) return outOfTime();
        const limit = held(undefined);
        const call = opts.model.complete(
          {
            system: opts.system,
            ...(opts.context === undefined ? {} : { context: opts.context }),
            messages,
            tools: rewriting && opts.sameToolsOnRewrite !== true ? readSpecs : specs,
            // Past the limit every call would be refused, so none is asked for.
            ...(trace.length < maxToolCalls ? {} : { toolChoice: "none" as const }),
            maxOutputTokens: opts.maxOutputTokens ?? 4096,
            ...(limit === undefined ? {} : { timeoutMs: limit }),
          },
          pin,
        );
        // The adapter gives up in time; this is for one that does not.
        const result = await within(call, limit === undefined ? undefined : limit + MODEL_GRACE_MS);
        if (result === "late") return outOfTime();
        // The gate counts what it withheld itself; the receipts are withheld results too.
        attempts.push(
          ...result.attempts.map((a) =>
            a.outcome === "sent" || a.outcome === "failed"
              ? { ...a, withheld: a.withheld + receipts.length }
              : a,
          ),
        );
        if (!result.ok) {
          if (timeIsUp()) return outOfTime();
          problems = [...problems, result.code];
          return done("error", result.code, result.message);
        }
        // The rest of the turn goes to the destination that answered first, or nowhere.
        pin ??= { destination: result.destination };
        withheld = [...result.violations, ...receipts];
        provider = result.provider;
        // One read of the provider's object; only the copy is used from here on.
        const snapshot = snapshotResponse(result.response);
        if (!snapshot.ok) {
          problems = [...problems, snapshot.problem];
          return done("error", "malformed_response", MALFORMED_RESPONSE_ANSWER);
        }
        const response = snapshot.response;
        model = response.model;
        usage.inputTokens += response.usage.inputTokens;
        usage.outputTokens += response.usage.outputTokens;
        if (response.stop === "refusal") {
          problems = [...problems, "the model refused"];
          refuseActions(response.toolCalls, "the model refused");
          return done("error", "model_refused", REFUSED_ANSWER);
        }
        if (response.stop === "max_tokens") {
          // Cut off: neither a complete answer nor a complete tool call.
          problems = [...problems, "the response was cut off at the output limit"];
          refuseActions(response.toolCalls, "the response was cut off at the output limit");
          return done("withheld", "cut_off", WITHHELD_ANSWER);
        }
        // Before the response is recorded and before any tool runs.
        const idProblem = toolCallIdProblem(response.toolCalls, usedIds);
        if (idProblem !== null) {
          problems = [...problems, idProblem];
          refuseActions(response.toolCalls, idProblem);
          return done("error", "malformed_response", MALFORMED_RESPONSE_ANSWER);
        }
        for (const c of response.toolCalls) usedIds.add(c.id);
        // Blank text is not sent back, nor a response that holds nothing else
        // but thinking: a provider refuses both.
        const said = (assistantMessage(response).content as ContentBlock[]).filter(
          (b) => b.type !== "text" || b.text.trim().length > 0,
        );
        if (said.some((b) => b.type === "text" || b.type === "tool_use"))
          messages.push({ role: "assistant", content: said });
        if (response.toolCalls.length === 0) {
          const text = response.text.trim();
          const { found, faithfulness } = checkAnswer(text);
          if (found.length === 0 && faithfulness !== null)
            return done(rewriting ? "regenerated" : "model", "answered", text, faithfulness);
          problems = [...problems, ...found];
          // A fixed message by default: nothing from the answer is quoted back (it may derive from restricted data).
          messages.push({
            role: "user",
            content:
              opts.rewriteRequest?.(found, withheld) ??
              `[Mantua check] Your answer was not shown: ${String(found.length)} thing(s) in it could not be checked against this turn's tool results. Rewrite it using only values in this turn's tool results. Answer the user directly; don't mention this check.`,
          });
          break;
        }
        // One at a time and in the order asked, as the assistant's loop runs them.
        const results: ToolResultBlock[] = [];
        for (const call of response.toolCalls) results.push(await runTool(call, rewriting));
        messages.push({ role: "user", content: results });
      }
    }
    return done("withheld", "not_checked", WITHHELD_ANSWER);
  };
  try {
    return await answer();
  } catch {
    // Not the error's own text: it may carry what the turn read.
    problems = [...problems, "the turn stopped on an unexpected error"];
    return done("error", "unexpected_error", USER_MESSAGES.unknown);
  }
}
