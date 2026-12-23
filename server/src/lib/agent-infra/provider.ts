/**
 * AGENT-02 — the provider-neutral model interface: messages in, text and
 * typed tool calls out, usage, and typed failures. Nothing here names a
 * vendor, builds a client, reads a setting or opens a connection; an
 * implementation is handed in.
 *
 * The message blocks deliberately use the same field names the outbound
 * inference gate reads (`tool_use` with `id` and `name`, `tool_result`
 * with `tool_use_id` and `content`), so the gate screens exactly the
 * request a provider is given, with no translation step in between that
 * could hide a tool result from it.
 */

import { analystFailure } from "../analyst-failure.ts";

export type TextBlock = { type: "text"; text: string };
export type ToolUseBlock = {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
};
export type ToolResultBlock = {
  type: "tool_result";
  tool_use_id: string;
  /** Always a string: the JSON the tool loop wrote. */
  content: string;
  is_error?: boolean;
};
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;
export type NeutralMessage = { role: "user" | "assistant"; content: string | ContentBlock[] };

/** A tool as offered to a model: its name, description and JSON Schema, nothing vendor-shaped. */
export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> };

export type ModelRequest = {
  system: string;
  messages: NeutralMessage[];
  tools: ToolSpec[];
  maxOutputTokens: number;
};

export type ToolCall = { id: string; name: string; input: Record<string, unknown> };
export const STOP_REASONS = ["end", "tool_calls", "max_tokens", "refusal"] as const;
export type StopReason = (typeof STOP_REASONS)[number];
export type Usage = { inputTokens: number; outputTokens: number };
export type ModelResponse = {
  text: string;
  toolCalls: ToolCall[];
  stop: StopReason;
  usage: Usage;
  /** The model id the provider answered with, recorded with the answer. */
  model: string;
};

export interface ModelProvider {
  /** This implementation's own id (an approved-failover list names these). */
  readonly id: string;
  /** Where a request goes: the destination the rights registry authorizes or not. */
  readonly destination: string;
  complete(request: ModelRequest): Promise<ModelResponse>;
}

export const PROVIDER_FAILURE_KINDS = [
  "billing_exhausted",
  "rate_limited",
  "outage",
  "invalid_request",
  "unknown",
] as const;
export type ProviderFailureKind = (typeof PROVIDER_FAILURE_KINDS)[number];

/** Failures after which another approved provider may be tried. */
export const FAILOVER_KINDS: readonly ProviderFailureKind[] = [
  "billing_exhausted",
  "rate_limited",
  "outage",
];

/** What a user reads. No vendor name, account detail or raw provider text. */
export const USER_MESSAGES: Readonly<Record<ProviderFailureKind, string>> = {
  billing_exhausted: analystFailure({
    status: 400,
    error: {
      error: { type: "invalid_request_error", message: "Your credit balance is too low" },
    },
  }).message,
  rate_limited: "The analyst is busy right now. Please try again in a minute.",
  outage: "The analyst is temporarily unavailable. Please try again later.",
  invalid_request: "The analyst could not process this request.",
  unknown: "The analyst hit an unexpected error.",
};

/** A classified provider failure. Its message is the user-facing one, never the provider's. */
export class ProviderError extends Error {
  readonly kind: ProviderFailureKind;
  readonly providerId: string;
  constructor(providerId: string, kind: ProviderFailureKind) {
    super(USER_MESSAGES[kind]);
    this.name = "ProviderError";
    this.kind = kind;
    this.providerId = providerId;
  }
}

const NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);

const field = (v: unknown, key: string): unknown =>
  v !== null && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined;

/**
 * Classify whatever a provider call threw, by shape only: an HTTP status,
 * a network error code, or the credit-exhaustion body the existing
 * `analystFailure` recognises. Unrecognised errors are `unknown`.
 */
export function classifyFailure(error: unknown): ProviderFailureKind {
  if (error instanceof ProviderError) return error.kind;
  if (analystFailure(error).code === "provider_credit_exhausted") return "billing_exhausted";
  const status = field(error, "status");
  if (typeof status === "number") {
    if (status === 402) return "billing_exhausted";
    if (status === 429) return "rate_limited";
    if (status === 408 || status >= 500) return "outage";
    if (status >= 400) return "invalid_request";
  }
  const code = field(error, "code") ?? field(field(error, "cause"), "code");
  if (typeof code === "string" && NETWORK_CODES.has(code)) return "outage";
  return "unknown";
}

/** @returns the classified error an adapter throws in place of the provider's own */
export const toProviderError = (providerId: string, raw: unknown): ProviderError =>
  raw instanceof ProviderError ? raw : new ProviderError(providerId, classifyFailure(raw));

/** @returns the assistant message that records a response in the conversation */
export function assistantMessage(response: ModelResponse): NeutralMessage {
  const content: ContentBlock[] = [];
  if (response.text.length > 0) content.push({ type: "text", text: response.text });
  for (const c of response.toolCalls)
    content.push({ type: "tool_use", id: c.id, name: c.name, input: c.input });
  return { role: "assistant", content };
}
