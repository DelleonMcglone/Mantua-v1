/**
 * AGENT-02 — two in-memory providers used to prove that one can be
 * substituted for the other. They share nothing but the neutral interface:
 * the scripted one replays a fixed list of turns, the planner one decides
 * each turn from the request it is given; their call ids, usage counts and
 * raw failure shapes differ on purpose. Neither sends anything anywhere,
 * and both keep a deep copy of every request they received so a test can
 * read exactly what a provider would have been handed.
 *
 * This module also holds the one list of what counts as an in-memory fake
 * (review AI-2): a module-private `WeakSet` that only the two constructors
 * below add to. `isInMemoryFake` reads it; nothing exported writes it.
 * Each fake is frozen before it is listed, so its `complete` cannot be
 * swapped for something that sends.
 */

import type { InMemoryProvider } from "./gated-model.ts";
import {
  type ModelRequest,
  type ModelResponse,
  type ProviderFailureKind,
  toProviderError,
} from "./provider.ts";

export type FakeFailure = Extract<
  ProviderFailureKind,
  "billing_exhausted" | "rate_limited" | "outage"
>;
export interface FakeStep {
  text?: string;
  calls?: { name: string; input: Record<string, unknown> }[];
  /** Fail this turn the way the fake's own "wire" would report it. */
  fail?: FakeFailure;
  /** End this turn as a refusal or as cut off at the output limit, instead of normally. */
  stop?: "refusal" | "max_tokens";
}
export interface FakeProvider extends InMemoryProvider {
  /** Every request received, in order, deep-copied. */
  readonly received: ModelRequest[];
}

const IN_MEMORY_FAKES = new WeakSet<object>();

/** @returns true only for an object built by `scriptedProvider` or `plannerProvider` */
export const isInMemoryFake = (provider: unknown): boolean =>
  typeof provider === "object" && provider !== null && IN_MEMORY_FAKES.has(provider);

/** Freeze a fake (its request log stays appendable) and list it. */
function listed(fake: FakeProvider): FakeProvider {
  Object.freeze(fake);
  IN_MEMORY_FAKES.add(fake);
  return fake;
}

const chars = (request: ModelRequest) => JSON.stringify(request).length;

/** The scripted fake's raw errors: an HTTP status with a nested error body. */
const SCRIPTED_RAW: Readonly<Record<FakeFailure, unknown>> = {
  billing_exhausted: {
    status: 400,
    error: {
      error: {
        type: "invalid_request_error",
        message: "Your credit balance is too low (synthetic account acct-000)",
      },
    },
  },
  rate_limited: { status: 429, error: { error: { type: "rate_limit_error", message: "slow" } } },
  outage: { status: 529, error: { error: { type: "overloaded_error", message: "overloaded" } } },
};

/** The planner fake's raw errors: a bare status, or a network error with a cause. */
const PLANNER_RAW: Readonly<Record<FakeFailure, unknown>> = {
  billing_exhausted: { status: 402, detail: "quota exhausted for synthetic org-000" },
  rate_limited: { status: 429 },
  outage: { message: "fetch failed", cause: { code: "ECONNRESET" } },
};

function respond(
  id: string,
  model: string,
  step: FakeStep,
  callId: (n: number) => string,
  usage: { inputTokens: number; outputTokens: number },
): ModelResponse {
  const toolCalls = (step.calls ?? []).map((c, n) => ({
    id: callId(n),
    name: c.name,
    input: structuredClone(c.input),
  }));
  return {
    text: step.text ?? "",
    toolCalls,
    stop: step.stop ?? (toolCalls.length > 0 ? "tool_calls" : "end"),
    usage,
    model: `${id}/${model}`,
  };
}

/**
 * @param opts.steps one entry per request, in order; a request past the end is an outage
 * @returns a provider that replays the script
 */
export function scriptedProvider(opts: {
  id: string;
  destination: string;
  steps: readonly FakeStep[];
}): FakeProvider {
  const received: ModelRequest[] = [];
  return listed({
    id: opts.id,
    destination: opts.destination,
    inMemoryFake: true,
    received,
    complete(request) {
      received.push(structuredClone(request));
      const turn = received.length;
      const step = opts.steps.at(turn - 1);
      if (!step) return Promise.reject(toProviderError(opts.id, SCRIPTED_RAW.outage));
      if (step.fail) return Promise.reject(toProviderError(opts.id, SCRIPTED_RAW[step.fail]));
      return Promise.resolve(
        respond(opts.id, "scripted-1", step, (n) => `call_${String(turn)}_${String(n + 1)}`, {
          inputTokens: Math.ceil(chars(request) / 4),
          outputTokens: Math.ceil(JSON.stringify(step).length / 4),
        }),
      );
    },
  });
}

/**
 * @param opts.plan what to answer, from the request and how many requests came before it
 * @returns a provider that decides each turn from the request it is given
 */
export function plannerProvider(opts: {
  id: string;
  destination: string;
  plan: (request: ModelRequest, turn: number) => FakeStep;
}): FakeProvider {
  const received: ModelRequest[] = [];
  return listed({
    id: opts.id,
    destination: opts.destination,
    inMemoryFake: true,
    received,
    complete(request) {
      const copy = structuredClone(request);
      received.push(copy);
      const turn = received.length - 1;
      const step = opts.plan(copy, turn);
      if (step.fail) return Promise.reject(toProviderError(opts.id, PLANNER_RAW[step.fail]));
      return Promise.resolve(
        respond(
          opts.id,
          "planner-2",
          step,
          (n) => `fn-${String(turn).padStart(4, "0")}-${String.fromCharCode(97 + n)}`,
          { inputTokens: request.messages.length * 10, outputTokens: (step.text ?? "").length },
        ),
      );
    },
  });
}

/** How many tool results a request already carries (what a planner counts its progress by). */
export const toolResultsIn = (request: ModelRequest): number =>
  request.messages.reduce(
    (n, m) =>
      n +
      (typeof m.content === "string"
        ? 0
        : m.content.filter((b) => b.type === "tool_result").length),
    0,
  );

/**
 * A planner step function that plays the same script a scripted provider
 * would, keyed on the turn number: the simplest way to give both fakes the
 * same behaviour.
 */
export const planOf =
  (steps: readonly FakeStep[]) =>
  (_request: ModelRequest, turn: number): FakeStep =>
    steps.at(turn) ?? { fail: "outage" };
