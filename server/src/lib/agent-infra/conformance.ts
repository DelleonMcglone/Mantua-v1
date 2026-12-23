/**
 * AGENT-02 — the conformance kit: what any implementation of
 * `ModelProvider` must do before it may stand in for another. A subject
 * supplies a factory that builds a provider showing a named behaviour and
 * a way to read the requests it was handed, in neutral form (a real
 * adapter would build itself over a stub transport and translate what the
 * stub received back to neutral form). The checks run offline.
 */

import assert from "node:assert/strict";
import { inspect } from "node:util";
import {
  assistantMessage,
  type ModelProvider,
  type ModelRequest,
  ProviderError,
  STOP_REASONS,
  type ToolSpec,
  USER_MESSAGES,
} from "./provider.ts";

export type Behaviour =
  | { kind: "reply"; text: string }
  | {
      kind: "tool_then_reply";
      call: { name: string; input: Record<string, unknown> };
      text: string;
    }
  | {
      /** Two calls in the first response, one more in the next, then the reply. */
      kind: "two_rounds";
      first: readonly [
        { name: string; input: Record<string, unknown> },
        { name: string; input: Record<string, unknown> },
      ];
      second: { name: string; input: Record<string, unknown> };
      text: string;
    }
  | { kind: "stop"; stop: "refusal" | "max_tokens"; text: string }
  | { kind: "fail"; failure: "billing_exhausted" | "rate_limited" | "outage" };

export interface ConformanceSubject {
  name: string;
  make(behaviour: Behaviour): { provider: ModelProvider; received: () => ModelRequest[] };
}
export interface ConformanceCheck {
  name: string;
  run(): Promise<void>;
}

/** A schema with nesting, an enum, a default and a bound: all must arrive untouched. */
export const CONFORMANCE_TOOLS: ToolSpec[] = [
  {
    name: "synthetic_lookup",
    description: "[synthetic] Look up a made-up record.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1, maxLength: 64 },
        side: { type: "string", enum: ["yes", "no"], default: "yes" },
        window: {
          type: "object",
          properties: { days: { type: "integer", minimum: 1, maximum: 30 } },
          required: ["days"],
          additionalProperties: false,
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "synthetic_action",
    description: "[action] [synthetic] Record a made-up paper action.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

const requestOf = (): ModelRequest => ({
  system: "SYNTHETIC-FIXTURE system text.",
  messages: [{ role: "user", content: "SYNTHETIC-FIXTURE question" }],
  tools: structuredClone(CONFORMANCE_TOOLS),
  maxOutputTokens: 256,
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

const usageIsSane = (u: { inputTokens: number; outputTokens: number }) =>
  Number.isInteger(u.inputTokens) &&
  Number.isInteger(u.outputTokens) &&
  u.inputTokens >= 0 &&
  u.outputTokens >= 0;

/**
 * @returns everything readable on a thrown value, as text: its message,
 *   stack, own properties (hidden ones too) and its chain of causes.
 *   `JSON.stringify` of an `Error` is `{}`, which hides all of it.
 */
export function errorSurface(e: unknown): string {
  const parts: string[] = [];
  let cur: unknown = e;
  for (let depth = 0; depth < 8 && cur !== undefined && cur !== null; depth += 1) {
    parts.push(inspect(cur, { depth: 8, showHidden: true, breakLength: Infinity }));
    if (cur instanceof Error) parts.push(cur.message, cur.stack ?? "");
    if (typeof cur !== "object") break;
    cur = (cur as { cause?: unknown }).cause;
  }
  return parts.join("\n");
}

/** @returns the checks an implementation must pass, to be run by a test file */
export function conformanceChecks(subject: ConformanceSubject): ConformanceCheck[] {
  const CALL = { name: "synthetic_lookup", input: { id: "rec-1", window: { days: 7 } } };
  const OTHER = { name: "synthetic_action", input: {} };
  // The fakes' raw errors carry these; neither may be readable on what is thrown.
  const SECRETS = ["synthetic account acct-000", "synthetic org-000"];
  return [
    {
      name: "a plain reply is text, no tool calls, a neutral stop reason and sane usage",
      async run() {
        const { provider } = subject.make({ kind: "reply", text: "A made-up answer." });
        const res = await provider.complete(requestOf());
        assert.equal(res.text, "A made-up answer.");
        assert.deepEqual(res.toolCalls, []);
        assert.equal(res.stop, "end");
        assert.ok(STOP_REASONS.includes(res.stop));
        assert.ok(usageIsSane(res.usage), "usage is non-negative integers");
        assert.ok(res.model.length > 0, "the answering model id is reported");
      },
    },
    {
      name: "the request is not mutated",
      async run() {
        const { provider } = subject.make({ kind: "reply", text: "ok" });
        const request = deepFreeze(requestOf());
        const before = JSON.stringify(request);
        await provider.complete(request);
        assert.equal(JSON.stringify(request), before);
      },
    },
    {
      name: "tool schemas, the system text and the messages arrive unchanged",
      async run() {
        const { provider, received } = subject.make({ kind: "reply", text: "ok" });
        const request = requestOf();
        await provider.complete(request);
        const [got] = received();
        assert.ok(got, "the subject reports the request it received");
        assert.deepEqual(got.tools, CONFORMANCE_TOOLS);
        assert.equal(got.system, request.system);
        assert.deepEqual(got.messages, request.messages);
        assert.equal(got.maxOutputTokens, request.maxOutputTokens);
      },
    },
    {
      name: "a tool call comes back typed: an id, an offered tool's name, an object input",
      async run() {
        const { provider } = subject.make({ kind: "tool_then_reply", call: CALL, text: "done" });
        const res = await provider.complete(requestOf());
        assert.equal(res.stop, "tool_calls");
        assert.equal(res.toolCalls.length, 1);
        const [call] = res.toolCalls;
        assert.ok(call);
        assert.ok(call.id.length > 0);
        assert.equal(call.name, CALL.name);
        assert.deepEqual(call.input, CALL.input);
      },
    },
    {
      name: "a tool result goes back byte for byte under the call's id, and the reply follows",
      async run() {
        const { provider, received } = subject.make({
          kind: "tool_then_reply",
          call: CALL,
          text: "done",
        });
        const first = requestOf();
        const res = await provider.complete(first);
        const [call] = res.toolCalls;
        assert.ok(call);
        const content = JSON.stringify({ resultId: "R1", data: { value: 0.4217, note: "ü ¢ —" } });
        const second: ModelRequest = {
          ...first,
          messages: [
            ...first.messages,
            assistantMessage(res),
            {
              role: "user",
              content: [{ type: "tool_result", tool_use_id: call.id, content }],
            },
          ],
        };
        const reply = await provider.complete(second);
        assert.equal(reply.text, "done");
        assert.deepEqual(reply.toolCalls, []);
        const got = received()[1];
        assert.ok(got);
        assert.deepEqual(got.messages, second.messages);
      },
    },
    {
      name: "the same request to a fresh provider gives the same response, with unique call ids",
      async run() {
        const { provider } = subject.make({ kind: "tool_then_reply", call: CALL, text: "x" });
        const a = await provider.complete(requestOf());
        const other = subject.make({ kind: "tool_then_reply", call: CALL, text: "x" });
        const b = await other.provider.complete(requestOf());
        assert.deepEqual(a, b, "the same request to a fresh provider gives the same response");
        assert.equal(new Set(a.toolCalls.map((c) => c.id)).size, a.toolCalls.length);
      },
    },
    ...(["billing_exhausted", "rate_limited", "outage"] as const).map((failure) => ({
      name: `${failure} is thrown as a classified ProviderError with no provider text in it`,
      async run() {
        const { provider } = subject.make({ kind: "fail", failure });
        await assert.rejects(provider.complete(requestOf()), (e: unknown) => {
          assert.ok(e instanceof ProviderError, "a ProviderError, not the provider's own error");
          assert.equal(e.kind, failure);
          assert.equal(e.providerId, provider.id);
          assert.equal(e.message, USER_MESSAGES[failure]);
          const surface = errorSurface(e);
          for (const secret of SECRETS)
            assert.ok(
              !surface.includes(secret),
              "the provider's own text is readable on the error",
            );
          return true;
        });
      },
    })),
    {
      // The rights gate attributes a result to a tool by call id (review AI-1).
      name: "every tool call has its own id: two calls in one response, and a call in the next round",
      async run() {
        const { provider } = subject.make({
          kind: "two_rounds",
          first: [CALL, OTHER],
          second: CALL,
          text: "done",
        });
        const first = requestOf();
        const a = await provider.complete(first);
        assert.equal(a.stop, "tool_calls");
        assert.deepEqual(
          a.toolCalls.map((c) => c.name),
          [CALL.name, OTHER.name],
        );
        const second: ModelRequest = {
          ...first,
          messages: [
            ...first.messages,
            assistantMessage(a),
            {
              role: "user",
              content: a.toolCalls.map((c) => ({
                type: "tool_result" as const,
                tool_use_id: c.id,
                content: JSON.stringify({ resultId: "R", data: {} }),
              })),
            },
          ],
        };
        const b = await provider.complete(second);
        assert.equal(b.toolCalls.length, 1);
        const ids = [...a.toolCalls, ...b.toolCalls].map((c) => c.id);
        for (const id of ids)
          assert.ok(typeof id === "string" && id.length > 0, "a call id is a non-empty string");
        assert.equal(new Set(ids).size, ids.length, "no two tool calls of a turn share an id");
      },
    },
    ...(["refusal", "max_tokens"] as const).map((stop) => ({
      name: `a ${stop} stop is reported as "${stop}", not as a finished answer`,
      async run() {
        const { provider } = subject.make({ kind: "stop", stop, text: "A made-up part" });
        const res = await provider.complete(requestOf());
        assert.equal(res.stop, stop);
        assert.deepEqual(res.toolCalls, []);
      },
    })),
  ];
}
