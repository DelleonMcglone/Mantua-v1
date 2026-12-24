/**
 * AGENT-05 — one agent workflow, end to end, on the neutral interface:
 * research → compare → portfolio analysis → paper preview → paper order →
 * monitor. Each step is a typed tool over a deterministic service behind a
 * small interface (`WorkflowServices`); the harness runs the turn through
 * `runTurn`, so every tool call and result is traced, and the validator
 * fails the run when
 *
 *  (a) a number in the final explanation is in no traced result (the
 *      existing faithfulness check, over the trace),
 *  (b) the explanation claims a step that never ran, or
 *  (c) a traced tool result differs from what the deterministic service
 *      itself answers for the same input, replayed in order.
 *
 * There is no live order here: the only action tools are the paper
 * preview and the paper order.
 *
 * WHAT THE VALIDATOR IS NOT (PR #576 review, AI-4). A pass is not proof
 * that an explanation is true. It means these particular checks found
 * nothing: every digit-written number has a value of that size in a
 * successful tool output, signed and directed amounts agree in sign with
 * one, no step named by the claim vocabulary is missing from the trace,
 * and the trace replays. Numbers written with a magnitude suffix or as
 * number words are refused as unverifiable, not read. Still unchecked:
 * small number words ("one" to "nineteen"), what a number is said to be
 * (a cost quoted as a profit), paraphrased step claims ("the trade went
 * through"), and single-word names. The claim vocabulary also fires on a
 * negation ("I did not place the order"), which fails the run when that
 * step did not happen: the error is toward refusing. `ran`, read from
 * the trace, is the record of what happened; the explanation is not.
 * The number matcher itself is `assistant/faithful.ts`, outside this
 * directory; it also refuses a wrong sign, so both checks may report one.
 */

import { isDeepStrictEqual } from "node:util";
import { z, type ZodType } from "zod";
import { checkFaithfulness } from "../assistant/faithful.ts";
import type { GatedModel } from "./gated-model.ts";
import {
  errorText,
  evidenceOf,
  MAX_CHECKED_ANSWER_CHARS,
  type NeutralTool,
  runTurn,
  toJsonSafe,
  type TraceEntry,
  type TurnResult,
  UNSERIALIZABLE_RESULT,
} from "./tool-loop.ts";

export const WORKFLOW_STEPS = [
  "research",
  "compare",
  "portfolio",
  "paper_preview",
  "paper_order",
  "monitor",
] as const;
export type WorkflowStep = (typeof WORKFLOW_STEPS)[number];

type Json = Record<string, unknown>;

/**
 * The deterministic services a workflow reads and acts through. Each
 * answer is plain JSON and is the service's own: a tool adds nothing.
 */
export interface WorkflowServices {
  research(input: { gameId: string }): Promise<Json>;
  compare(input: { gameId: string }): Promise<Json>;
  portfolio(input: { accountId: string }): Promise<Json>;
  paperPreview(input: { contractId: string; contracts: number }): Promise<Json>;
  paperOrder(input: { previewId: string }): Promise<Json>;
  monitor(input: { orderId: string }): Promise<Json>;
}

export interface WorkflowToolSpec<I = unknown> {
  step: WorkflowStep;
  name: string;
  description: string;
  kind: "read" | "action";
  /**
   * Research carries third-party text; it crosses the untrusted envelope.
   * Omitted means wrapped; an error result is wrapped either way.
   */
  external?: boolean;
  input: ZodType<I>;
  call(services: WorkflowServices, input: I): Promise<unknown>;
}

const spec = <I>(s: WorkflowToolSpec<I>): WorkflowToolSpec<I> => s;
const id = z.string().min(1).max(128);

export const WORKFLOW_TOOLS: readonly WorkflowToolSpec[] = [
  spec({
    step: "research",
    name: "wf_research",
    description: "Research findings for one game.",
    kind: "read",
    external: true,
    input: z.object({ gameId: id }),
    call: (s, i) => s.research(i),
  }),
  spec({
    step: "compare",
    name: "wf_compare",
    description: "Compare the venues' prices for one game.",
    kind: "read",
    external: true,
    input: z.object({ gameId: id }),
    call: (s, i) => s.compare(i),
  }),
  spec({
    step: "portfolio",
    name: "wf_portfolio",
    description: "The paper portfolio: cash, positions and exposure.",
    kind: "read",
    external: false,
    input: z.object({ accountId: id }),
    call: (s, i) => s.portfolio(i),
  }),
  spec({
    step: "paper_preview",
    name: "wf_paper_preview",
    description: "Preview a paper order: price, cost and the most it can lose.",
    kind: "action",
    external: false,
    input: z.object({ contractId: id, contracts: z.number().int().min(1).max(10_000) }),
    call: (s, i) => s.paperPreview(i),
  }),
  spec({
    step: "paper_order",
    name: "wf_paper_order",
    description: "Start a paper order from a preview. Simulated, no real money.",
    kind: "action",
    external: false,
    input: z.object({ previewId: id }),
    call: (s, i) => s.paperOrder(i),
  }),
  spec({
    step: "monitor",
    name: "wf_monitor",
    description: "The state of a paper order and its position now.",
    kind: "read",
    external: false,
    input: z.object({ orderId: id }),
    call: (s, i) => s.monitor(i),
  }),
];

/** @returns the workflow's tools bound to the services they call */
export const bindTools = (
  services: WorkflowServices,
  specs: readonly WorkflowToolSpec[] = WORKFLOW_TOOLS,
): NeutralTool[] =>
  specs.map((s) => ({
    name: s.name,
    description: s.description,
    kind: s.kind,
    ...(s.external === undefined ? {} : { external: s.external }),
    input: s.input,
    run: (input: unknown) => s.call(services, input),
  }));

/** How an explanation says a step happened. A step named this way must be in the trace. */
export const STEP_CLAIMS: Readonly<Record<WorkflowStep, RegExp>> = {
  research: /\bresearch(ed)?\b/i,
  compare: /\bcompar(ed|ing|ison)\b/i,
  portfolio: /\bportfolio\b/i,
  paper_preview: /\bpreview(ed)?\b/i,
  paper_order:
    /\b(placed|started|submitted|filled)\b[^.\n]{0,30}\border\b|\border\b[^.\n]{0,30}\b(was |is |has been )?(placed|started|submitted|filled)\b/i,
  monitor: /\bmonitor(ed|ing)?\b/i,
};

/** @returns the steps the text says were done */
export const claimedSteps = (text: string): WorkflowStep[] =>
  WORKFLOW_STEPS.filter((s) => STEP_CLAIMS[s].test(text));

/** A number scaled by a suffix or written in scientific form: "$250k", "3x", "1e6". */
const SCALED_NUMBER =
  /(?<![\w.])\$?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|mm|b|bn|x|thousand|million|billion|trillion)\b|e[+-]?\d+\b)/gi;
/** Amounts in words. "one" to "nineteen" are ordinary words too often to refuse. */
const NUMBER_WORD =
  /\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|dozen)\b/gi;
/** A number with a written sign ("−$0.20", "+3.5") or a direction ("up $0.20", "down 2%"). */
const SIGNED_NUMBER =
  /(?:(?<![\w.+−-])([+−-])|\b(up|down)\s+(?:by\s+)?)\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?!\d)/gi;

/** Every finite number in the successful tool outputs, with its sign. */
function signedNumbers(evidence: readonly unknown[]): number[] {
  const out: number[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "number") {
      if (Number.isFinite(v)) out.push(v);
    } else if (typeof v === "string") {
      const n = Number(v);
      if (v.trim() !== "" && Number.isFinite(n)) out.push(n);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
  };
  evidence.forEach(walk);
  return out;
}

/**
 * @returns the signed or directed amounts in the text that no tool output
 *   holds with that sign, in any of the usual scalings (as written, as a
 *   percentage or cents, as basis points). Zero agrees with either sign.
 */
export function signMismatches(text: string, evidence: readonly unknown[]): string[] {
  const numbers = signedNumbers(evidence);
  const found: string[] = [];
  for (const m of text.matchAll(SIGNED_NUMBER)) {
    const [whole, sign = "", direction = "", int = "", frac = ""] = m;
    const negative = sign === "-" || sign === "−" || direction.toLowerCase() === "down";
    const value = Number((int + frac).replace(/,/g, ""));
    const half = 0.5 * 10 ** -Math.max(frac.length - 1, 0) + 1e-9;
    const agrees = numbers.some(
      (r) =>
        (r === 0 || r < 0 === negative) &&
        [1, 100, 10_000].some((scale) => Math.abs(Math.abs(r) - value / scale) <= half / scale),
    );
    if (!agrees) found.push(whole.trim());
  }
  return found;
}

export interface WorkflowProblem {
  kind:
    | "no_checked_answer"
    | "explanation_too_long"
    | "unsupported_number"
    | "unsupported_name"
    | "sign_mismatch"
    | "claimed_step_not_run"
    | "missing_step"
    | "unknown_tool"
    | "tool_result_mismatch";
  detail: string;
}
export interface WorkflowValidation {
  ok: boolean;
  problems: WorkflowProblem[];
  /** The steps that ran and returned a result, in order. */
  ran: WorkflowStep[];
}

/**
 * One call made again on the reference services, read as the loop reads a
 * tool: plain JSON, or an error result. It never rejects, so a service that
 * fails in any way is a reported difference and not a lost run. Results that
 * differ only in what JSON drops (NaN and null, an undefined field and a
 * missing one, a date and its text) count as the same.
 */
async function replayOf(
  tool: WorkflowToolSpec,
  reference: WorkflowServices,
  input: unknown,
): Promise<{ failed: boolean; value: unknown }> {
  let value: unknown;
  try {
    // A copy, so a tool that writes to its input leaves the trace as it was.
    value = await tool.call(reference, structuredClone(input));
  } catch (e) {
    return { failed: true, value: { error: errorText(e) } };
  }
  try {
    return { failed: false, value: toJsonSafe(value) };
  } catch {
    return { failed: true, value: { error: UNSERIALIZABLE_RESULT } };
  }
}

/**
 * @param input.explanation the final text shown to the user
 * @param input.trace every tool call and result of the run
 * @param input.reference a fresh instance of the deterministic services, in the state the run started from
 * @param input.requiredSteps steps the run must contain (default: none beyond what is claimed)
 * @param input.specs the tool definitions the reference answer is read through (default: the honest ones)
 */
export async function validateWorkflow(input: {
  explanation: string;
  trace: readonly TraceEntry[];
  reference: WorkflowServices;
  requiredSteps?: readonly WorkflowStep[];
  specs?: readonly WorkflowToolSpec[];
}): Promise<WorkflowValidation> {
  const problems: WorkflowProblem[] = [];
  const byName = new Map((input.specs ?? WORKFLOW_TOOLS).map((s) => [s.name, s]));
  const ran: WorkflowStep[] = [];

  // (c) Replay every call, in order, against the deterministic service.
  for (const entry of input.trace) {
    const tool = byName.get(entry.tool);
    if (!tool) {
      problems.push({ kind: "unknown_tool", detail: `${entry.resultId} ${entry.tool}` });
      continue;
    }
    const replay = await replayOf(tool, input.reference, entry.input);
    if (replay.failed !== entry.error || !isDeepStrictEqual(replay.value, entry.output))
      problems.push({
        kind: "tool_result_mismatch",
        detail: `${entry.resultId} ${entry.tool}: the tool's result is not the service's answer for the same input`,
      });
    if (!entry.error) ran.push(tool.step);
  }

  // Bound the text before any of the checks below reads it.
  const tooLong = input.explanation.length > MAX_CHECKED_ANSWER_CHARS;
  if (tooLong)
    problems.push({
      kind: "explanation_too_long",
      detail: `${String(input.explanation.length)} characters; at most ${String(MAX_CHECKED_ANSWER_CHARS)} are checked`,
    });
  const explanation = tooLong ? "" : input.explanation;

  // (b) Every step the explanation claims, and every required step, ran.
  for (const step of claimedSteps(explanation))
    if (!ran.includes(step))
      problems.push({ kind: "claimed_step_not_run", detail: `the explanation claims "${step}"` });
  for (const step of input.requiredSteps ?? [])
    if (!ran.includes(step)) problems.push({ kind: "missing_step", detail: step });

  // (a) Every number and name in the explanation is in a successful tool OUTPUT.
  const evidence = evidenceOf(input.trace);
  for (const u of checkFaithfulness(explanation, evidence).unsupported)
    problems.push({
      kind: u.kind === "number" ? "unsupported_number" : "unsupported_name",
      detail: u.text,
    });
  // A scaled number or an amount in words cannot be matched to a result: refused, not guessed.
  for (const m of [...explanation.matchAll(SCALED_NUMBER), ...explanation.matchAll(NUMBER_WORD)])
    problems.push({ kind: "unsupported_number", detail: m[0].trim() });
  for (const detail of signMismatches(explanation, evidence))
    problems.push({ kind: "sign_mismatch", detail });

  return { ok: problems.length === 0, problems, ran };
}

export const WORKFLOW_SYSTEM =
  "You run one workflow with the tools given: research the game, compare prices, read the paper portfolio, preview a paper order, start it, then monitor it. Use only values from tool results. Say only what you did.";

export interface WorkflowRun {
  turn: TurnResult;
  validation: WorkflowValidation;
}

/**
 * @param input.model the model, behind the gate
 * @param input.services the services the tools call
 * @param input.reference a second, fresh instance of the same services for the validator's replay
 * @param input.specs the tool definitions (tests swap one for a faulty tool)
 * @returns the turn, its trace and the verdict
 */
export async function runWorkflow(input: {
  model: GatedModel;
  services: WorkflowServices;
  reference: WorkflowServices;
  request: string;
  requiredSteps?: readonly WorkflowStep[];
  specs?: readonly WorkflowToolSpec[];
}): Promise<WorkflowRun> {
  const specs = input.specs ?? WORKFLOW_TOOLS;
  const paperActions = new Set(specs.filter((s) => s.kind === "action").map((s) => s.name));
  const turn = await runTurn({
    model: input.model,
    tools: bindTools(input.services, specs),
    system: WORKFLOW_SYSTEM,
    message: input.request,
    // The only actions here are paper ones, on in-memory services: this
    // harness allows exactly its own action tools and nothing else. A
    // tool that moved money would need the execution gate here instead.
    authorizeAction: (call) => paperActions.has(call.tool),
  });
  const validation = await validateWorkflow({
    explanation: turn.mode === "model" || turn.mode === "regenerated" ? turn.text : "",
    trace: turn.trace,
    reference: input.reference,
    requiredSteps: input.requiredSteps ?? WORKFLOW_STEPS,
  });
  if (turn.mode !== "model" && turn.mode !== "regenerated")
    validation.problems.unshift({
      kind: "no_checked_answer",
      detail: `${turn.mode}: ${turn.problems.join("; ")}`,
    });
  return { turn, validation: { ...validation, ok: validation.problems.length === 0 } };
}
