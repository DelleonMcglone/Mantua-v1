/**
 * What one model call leaves behind (plan section 10): who was called, the
 * token counts, the cost and how it ended. Pure.
 *
 * Everything read from a provider is untrusted. Only a fixed set of fields
 * is looked at, each once and as plain data: an accessor is not run and a
 * Proxy is not asked, so reading a response cannot change what the turn
 * reads after. A count is kept only when it is a whole number from 0 to
 * `MAX_TOKENS`; otherwise it is null, the record says "missing" or
 * "malformed", and the call is unpriced. The call is still recorded. Of an
 * error only its counts and model name are read, never its text.
 */

import { types } from "node:util";
import type { NewModelUsageRow } from "../../db/schema/model-usage.ts";
import {
  MODEL_NAME,
  MODEL_PRICES,
  type PriceBook,
  priceCall,
  type TokenCounts,
} from "./model-prices.ts";
import { type ProviderFailureKind, STOP_REASONS } from "./provider.ts";

export const USAGE_SURFACES = [
  "ops_assistant",
  "home_chat",
  "sports_agent",
  "support_chat",
  "research_agents",
  "eval",
] as const;
export type UsageSurface = (typeof USAGE_SURFACES)[number];

/** Larger than any real call: a count above it is unusable. The table has the same limit. */
export const MAX_TOKENS = 1_000_000_000;

/** An answer that cannot be read as one is a failed call, though the provider did not say so. */
export type CallFailureKind = ProviderFailureKind | "malformed_response";

export type UsageRow = Omit<NewModelUsageRow, "recordedAt">;

/** How a call ended, as the gated model saw it. */
export type CallEnd =
  | { kind: "answered"; response: unknown }
  | { kind: "failed"; failure: ProviderFailureKind; error: unknown };

export interface CallContext {
  callId: string;
  requestId: string;
  surface: UsageSurface;
  provider: string;
  destination: string;
  calledAtMs: number;
}

/** A field that is there but is not plain data. */
const UNREADABLE = Symbol("unreadable");

function plainField(from: unknown, key: string): unknown {
  if (from === null || typeof from !== "object") return undefined;
  if (types.isProxy(from)) return UNREADABLE;
  const d = Object.getOwnPropertyDescriptor(from, key);
  if (d === undefined) return undefined;
  return "value" in d ? (d.value as unknown) : UNREADABLE;
}

type Count = number | "missing" | "malformed";
const countOf = (usage: unknown, key: string): Count => {
  if (usage === undefined || usage === null) return "missing";
  if (typeof usage !== "object") return "malformed";
  const v = plainField(usage, key);
  if (v === undefined || v === null) return "missing";
  // `+ 0` turns -0 into 0.
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_TOKENS
    ? v + 0
    : "malformed";
};

/**
 * A short identifier, or null. Refuses anything with a space or an `@`, and
 * anything that starts with a digit (so an address written `0x…`). It cannot
 * tell a name from another single word: one that fits the pattern is kept.
 */
const identifier = (v: unknown, pattern: RegExp): string | null =>
  typeof v === "string" && pattern.test(v) ? v : null;
const PROVIDER_ID = /^[A-Za-z][A-Za-z0-9._-]{0,39}$/;

/** Recorded in place of a provider id that is not a short identifier. */
export const UNRECOGNISED_PROVIDER = "unrecognised";

function endOf(end: CallEnd): Pick<UsageRow, "outcome" | "failureKind"> {
  const failed = (failureKind: CallFailureKind) => ({ outcome: "failed", failureKind });
  if (end.kind === "failed") return failed(end.failure);
  const stop = plainField(end.response, "stop");
  const usable =
    STOP_REASONS.some((s) => s === stop) &&
    typeof plainField(end.response, "text") === "string" &&
    Array.isArray(plainField(end.response, "toolCalls"));
  if (!usable) return failed("malformed_response");
  return { outcome: stop === "refusal" ? "refused" : "ok", failureKind: null };
}

/**
 * @returns the row for one call
 * @throws when the call's time is not a usable one: a record cannot be placed or priced without it
 */
export function usageRow(c: CallContext, end: CallEnd, prices: PriceBook = MODEL_PRICES): UsageRow {
  const calledAt = new Date(c.calledAtMs);
  if (Number.isNaN(calledAt.getTime())) throw new Error("the time of the call is not usable");
  const from = end.kind === "answered" ? end.response : end.error;
  const usage = plainField(from, "usage");
  const counts = {
    input: countOf(usage, "inputTokens"),
    output: countOf(usage, "outputTokens"),
    cacheRead: countOf(usage, "cacheReadTokens"),
    cacheWrite5m: countOf(usage, "cacheWrite5mTokens"),
    cacheWrite1h: countOf(usage, "cacheWrite1hTokens"),
  };
  const all = Object.values(counts);
  const usageStatus = all.includes("malformed")
    ? "malformed"
    : all.includes("missing")
      ? "missing"
      : "reported";
  const model = identifier(plainField(from, "model"), MODEL_NAME);
  const priced =
    usageStatus === "reported" && model !== null
      ? priceCall({ ...c, model }, counts as TokenCounts, prices)
      : null;
  const kept = (n: Count): number | null => (typeof n === "number" ? n : null);
  return {
    callId: c.callId,
    requestId: c.requestId,
    calledAt,
    surface: c.surface,
    provider: identifier(c.provider, PROVIDER_ID) ?? UNRECOGNISED_PROVIDER,
    model,
    ...endOf(end),
    usageStatus,
    inputTokens: kept(counts.input),
    outputTokens: kept(counts.output),
    cacheReadTokens: kept(counts.cacheRead),
    cacheWrite5mTokens: kept(counts.cacheWrite5m),
    cacheWrite1hTokens: kept(counts.cacheWrite1h),
    priceVersion: priced?.priceVersion ?? null,
    costUsd: priced?.costUsd ?? null,
  };
}
