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
 *
 * Classifying an error never throws, even if some of its fields cannot be
 * read. One that still shows a 429, a 5xx or a billing failure is classified
 * by that, so it can fail over like any other, to an approved provider only.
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
/**
 * The model's own reasoning, signed or encrypted by the provider. Mantua
 * does not read it: it goes back in the same turn as it came, unless the
 * rights gate leaves it out.
 */
export type ThinkingBlock =
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "redacted_thinking"; data: string };
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock | ThinkingBlock;
export type NeutralMessage = { role: "user" | "assistant"; content: string | ContentBlock[] };

/** A tool as offered to a model: its name, description and JSON Schema, nothing vendor-shaped. */
export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> };

export type ModelRequest = {
  system: string;
  /** System text of this turn alone, kept apart so the part above can be cached. */
  context?: string;
  messages: NeutralMessage[];
  tools: ToolSpec[];
  /** "none": the tools are listed but may not be called. Absent: the model decides. */
  toolChoice?: "none";
  maxOutputTokens: number;
  /** How long the answer may take, retries included; then the adapter gives up with an `outage`. */
  timeoutMs?: number;
};

export type ToolCall = { id: string; name: string; input: Record<string, unknown> };
export const STOP_REASONS = ["end", "tool_calls", "max_tokens", "refusal"] as const;
export type StopReason = (typeof STOP_REASONS)[number];
/**
 * Token counts as an adapter reports them. `inputTokens` is input that was
 * neither read from nor written to a cache. An adapter reports every count,
 * 0 included: one left out makes the call's usage record unpriced
 * (`usage-record.ts`), because an unreported cache count is not zero.
 */
export type Usage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  /** Written to the 5-minute cache. */
  cacheWrite5mTokens?: number;
  /** Written to the 1-hour cache, which costs more. */
  cacheWrite1hTokens?: number;
};
export type ModelResponse = {
  text: string;
  toolCalls: ToolCall[];
  /**
   * The whole response in order, when it holds more than text and calls
   * (thinking). It repeats `text` (its text blocks, one per line) and
   * `toolCalls`, and is what goes back in the next request.
   */
  blocks?: ContentBlock[];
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
  "auth",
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
  // A rejected credential is Mantua's to fix, not the user's: the same words as an outage.
  auth: "The analyst is temporarily unavailable. Please try again later.",
  invalid_request: "The analyst could not process this request.",
  unknown: "The analyst hit an unexpected error.",
};

/** A classified provider failure. Its message is the user-facing one, never the provider's. */
export class ProviderError extends Error {
  readonly kind: ProviderFailureKind;
  readonly providerId: string;
  /** What the provider had already counted, and for which model, when it failed part-way. */
  readonly usage?: Usage;
  readonly model?: string;
  /** The shape of the raw failure, read before it was put aside. */
  readonly diagnostic?: FailureDiagnostic;
  constructor(
    providerId: string,
    kind: ProviderFailureKind,
    known: { usage?: Usage; model?: string; diagnostic?: FailureDiagnostic } = {},
  ) {
    super(USER_MESSAGES[kind]);
    this.name = "ProviderError";
    this.kind = kind;
    this.providerId = providerId;
    if (known.usage !== undefined) this.usage = known.usage;
    if (known.model !== undefined) this.model = known.model;
    if (known.diagnostic !== undefined) this.diagnostic = known.diagnostic;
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

/** Timeouts by code: the request may never have been answered. */
const TIMEOUT_CODES = new Set([
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ESOCKETTIMEDOUT",
  "ECONNABORTED",
]);

/** An HTTP status as a number, whether the error carries it as a number or as "429". */
function statusOf(error: unknown): number | null {
  const raw = field(error, "status") ?? field(error, "statusCode");
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  if (typeof raw === "string" && /^\d{3}$/.test(raw)) return Number(raw);
  return null;
}

/**
 * Classify whatever a provider call threw, by shape only: an HTTP status
 * (a number or a three-digit string), a network error code, a timeout, or
 * the credit-exhaustion body the existing `analystFailure` recognises.
 * Unrecognised errors are `unknown`.
 *
 * A caller's own abort (`AbortError`) is deliberately left `unknown`: it
 * is not a provider failure, and `unknown` never fails over, so a request
 * the caller cancelled is not sent on to another provider. Never throws: an
 * error whose fields cannot be read is `unknown` too.
 */
export function classifyFailure(error: unknown): ProviderFailureKind {
  try {
    return kindOf(error);
  } catch {
    return "unknown";
  }
}

function kindOf(error: unknown): ProviderFailureKind {
  if (error instanceof ProviderError) return error.kind;
  if (analystFailure(error).code === "provider_credit_exhausted") return "billing_exhausted";
  const status = statusOf(error);
  if (status !== null) {
    if (status === 402) return "billing_exhausted";
    if (status === 429) return "rate_limited";
    if (status === 401 || status === 403) return "auth";
    if (status === 408 || status >= 500) return "outage";
    if (status >= 400) return "invalid_request";
  }
  const cause = field(error, "cause");
  const code = field(error, "code") ?? field(cause, "code");
  if (typeof code === "string" && (NETWORK_CODES.has(code) || TIMEOUT_CODES.has(code)))
    return "outage";
  const timedOut = (v: unknown): boolean => {
    const name = field(v, "name");
    return typeof name === "string" && /timeout/i.test(name);
  };
  if (timedOut(error) || timedOut(cause)) return "outage";
  return "unknown";
}

/** The shape of a raw failure, for an operator: never its message or body. */
export interface FailureDiagnostic {
  name: string | null;
  status: number | null;
  code: string | null;
  /** The provider's id for the request, when it gave one: what its support asks for. */
  requestId?: string;
}

/** A short identifier-like token, or null: free text never passes. */
const token = (v: unknown): string | null =>
  typeof v === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(v) ? v : null;

/**
 * @returns what kind of error a provider call threw, redacted to its
 *   class name, HTTP status, error code (or its type, a fixed word of the
 *   provider's) and request id. The provider's own text
 *   (message, body, headers) is never copied, so the record can be kept.
 *   Never throws: all null when the error's fields cannot be read.
 */
export function diagnosticOf(error: unknown): FailureDiagnostic {
  try {
    if (error instanceof ProviderError && error.diagnostic !== undefined) return error.diagnostic;
    const code = field(error, "code") ?? field(field(error, "cause"), "code");
    const requestId = field(error, "requestID");
    return {
      name: token(field(error, "name")),
      status: statusOf(error),
      code: token(code ?? field(error, "type")),
      ...(typeof requestId === "string" && /^req_[A-Za-z0-9]{1,64}$/.test(requestId)
        ? { requestId }
        : {}),
    };
  } catch {
    return { name: null, status: null, code: null };
  }
}

/** @returns the classified error an adapter throws in place of the provider's own */
export const toProviderError = (providerId: string, raw: unknown): ProviderError =>
  raw instanceof ProviderError ? raw : new ProviderError(providerId, classifyFailure(raw));

/** @returns the assistant message that records a response in the conversation */
export function assistantMessage(response: ModelResponse): NeutralMessage {
  if (response.blocks !== undefined) return { role: "assistant", content: response.blocks };
  const content: ContentBlock[] = [];
  if (response.text.length > 0) content.push({ type: "text", text: response.text });
  for (const c of response.toolCalls)
    content.push({ type: "tool_use", id: c.id, name: c.name, input: c.input });
  return { role: "assistant", content };
}
