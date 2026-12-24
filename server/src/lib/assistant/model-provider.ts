/**
 * The ops assistant's model behind the neutral interface (capability plan
 * B4): each request becomes the Messages API request the existing loop
 * sends (`request.ts`: the pinned model, adaptive thinking, the cached
 * prompt), and each reply becomes neutral text, calls and token counts.
 * Thinking goes back in the same turn as it came, which the API requires
 * while tools are used.
 *
 * It is here and not in `agent-infra`, which holds nothing of one vendor's.
 * The client is handed in: this file opens no connection and reads no key.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { APIConnectionError, APIConnectionTimeoutError } from "@anthropic-ai/sdk";
import {
  type ContentBlock,
  classifyFailure,
  diagnosticOf,
  type ModelProvider,
  type ModelRequest,
  type ModelResponse,
  ProviderError,
  type StopReason,
  type Usage,
} from "../agent-infra/provider.ts";
import { ASSISTANT_MODEL } from "./prompt.ts";

export const PROVIDER_ID = "anthropic";
/** The rights registry's name for where these requests go. */
export const DESTINATION = "anthropic";

const toParams = (r: ModelRequest): Anthropic.MessageCreateParamsNonStreaming => ({
  model: ASSISTANT_MODEL,
  max_tokens: r.maxOutputTokens,
  system: [
    { type: "text", text: r.system, cache_control: { type: "ephemeral" } },
    ...(r.context === undefined ? [] : [{ type: "text" as const, text: r.context }]),
  ],
  thinking: { type: "adaptive" },
  output_config: { effort: "medium" },
  tools: r.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
  })),
  tool_choice: { type: r.toolChoice ?? "auto" },
  messages: r.messages,
});

/** A count the reply does not give is left out, never 0: the call is then recorded as unpriced. */
function usageOf(u: Partial<Anthropic.Usage> | null | undefined): Usage {
  const written = u?.cache_creation;
  // With nothing written there is nothing to split; any other total needs the reply's own split.
  const none = u?.cache_creation_input_tokens === 0 ? 0 : undefined;
  const counts = {
    inputTokens: u?.input_tokens,
    outputTokens: u?.output_tokens,
    cacheReadTokens: u?.cache_read_input_tokens,
    cacheWrite5mTokens: written?.ephemeral_5m_input_tokens ?? none,
    cacheWrite1hTokens: written?.ephemeral_1h_input_tokens ?? none,
  };
  return Object.fromEntries(
    Object.entries(counts).filter(([, n]) => n !== undefined && n !== null),
  ) as unknown as Usage;
}

function stopOf(reason: Anthropic.StopReason | null, calls: number): StopReason {
  if (reason === "refusal") return "refusal";
  // The context window ran out: cut off all the same.
  if (reason === "max_tokens" || (reason as string) === "model_context_window_exceeded")
    return "max_tokens";
  return calls > 0 ? "tool_calls" : "end";
}

function toResponse(m: Anthropic.Message): ModelResponse {
  // Each block whole, with the fields the neutral form does not name: the
  // provider asks for its turns back as it wrote them.
  const blocks = m.content.filter((b) =>
    // No server tool is offered, so nothing else can come.
    ["text", "tool_use", "thinking", "redacted_thinking"].includes(b.type),
  ) as ContentBlock[];
  const toolCalls = blocks.flatMap((b) =>
    b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input }] : [],
  );
  return {
    text: blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n"),
    toolCalls,
    blocks,
    stop: stopOf(m.stop_reason, toolCalls.length),
    usage: usageOf(m.usage),
    model: m.model,
  };
}

/** A `ModelClient` that can be told to stop. One that ignores it is left behind. */
export interface StoppableClient {
  create(
    params: Anthropic.MessageCreateParamsNonStreaming,
    options?: { signal: AbortSignal },
  ): Promise<Anthropic.Message>;
}

/** What went wrong, with its status, code and request id for the log and never its text. */
function failureOf(e: unknown): ProviderError {
  const diagnostic = diagnosticOf(e);
  // The client's own class for "not reached" and "no answer in time". Neither
  // carries a status, and the class does not show in the error's name.
  if (e instanceof APIConnectionError)
    return new ProviderError(PROVIDER_ID, "outage", {
      diagnostic: {
        ...diagnostic,
        name: e instanceof APIConnectionTimeoutError ? "ConnectionTimeout" : "ConnectionError",
      },
    });
  return new ProviderError(PROVIDER_ID, classifyFailure(e), { diagnostic });
}

/** The call, given up after `ms`: the request is aborted, retries and all. */
async function inTime(
  send: (options?: { signal: AbortSignal }) => Promise<Anthropic.Message>,
  ms: number | undefined,
): Promise<Anthropic.Message> {
  if (ms === undefined) return send();
  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new ProviderError(PROVIDER_ID, "outage", {
          diagnostic: { name: "TurnTimeLimit", status: null, code: null },
        }),
      );
      stop.abort();
    }, ms);
  });
  try {
    return await Promise.race([send({ signal: stop.signal }), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** @returns the assistant's model as a neutral provider, over a Messages API client */
export function assistantProvider(client: StoppableClient): ModelProvider {
  return {
    id: PROVIDER_ID,
    destination: DESTINATION,
    async complete(request) {
      let reply: Anthropic.Message;
      try {
        const params = toParams(request);
        reply = await inTime(
          (options) => (options ? client.create(params, options) : client.create(params)),
          request.timeoutMs,
        );
      } catch (e) {
        throw e instanceof ProviderError ? e : failureOf(e);
      }
      try {
        return toResponse(reply);
      } catch {
        // An answer that cannot be read was still billed.
        throw new ProviderError(PROVIDER_ID, "unknown", {
          usage: usageOf((reply as Partial<Anthropic.Message> | null)?.usage),
          model: (reply as Partial<Anthropic.Message> | null)?.model ?? "",
        });
      }
    },
  };
}
