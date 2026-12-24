import { bigint, index, numeric, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

/**
 * Migration 0092 — one row per model call that reached a provider, kept
 * indefinitely and insert-only (UPDATE, DELETE and TRUNCATE are refused).
 * Nothing here can hold a prompt, a tool result, an answer or a provider's
 * error text: the text columns are closed lists or short identifiers, held
 * by CHECKs in the migration. Nothing identifies a person: a row cannot be
 * removed, so there is no user, account, wallet, session or chat id.
 * Written by `lib/agent-infra/usage-recorder.ts`.
 */
const tokens = (name: string) => bigint(name, { mode: "number" });

export const modelUsage = pgTable(
  "model_usage",
  {
    /** Made once per call, before the write: a retried write is the same row. */
    callId: uuid("call_id").primaryKey(),
    /**
     * Shared by one request's rounds and failovers. A fresh random id, never
     * derived from a user, session, wallet or chat.
     */
    requestId: uuid("request_id").notNull(),
    calledAt: timestamp("called_at", { withTimezone: true, precision: 3 }).notNull(),
    /** "ops_assistant" | "home_chat" | "sports_agent" | "research_agents" | "eval". */
    surface: varchar("surface", { length: 16 }).notNull(),
    provider: varchar("provider", { length: 40 }).notNull(),
    /** The model the provider named; null when it named none (a failed call) or no usable name. */
    model: varchar("model", { length: 64 }),
    /** "ok" | "refused" | "failed". */
    outcome: varchar("outcome", { length: 8 }).notNull(),
    /** Set exactly when the call failed. */
    failureKind: varchar("failure_kind", { length: 20 }),
    /** "reported" (all five counts), "missing" (one or more absent) or "malformed" (one or more unusable). */
    usageStatus: varchar("usage_status", { length: 10 }).notNull(),
    /** Input that was neither read from nor written to a cache. */
    inputTokens: tokens("input_tokens"),
    outputTokens: tokens("output_tokens"),
    cacheReadTokens: tokens("cache_read_tokens"),
    /** The two cache lifetimes have different prices. */
    cacheWrite5mTokens: tokens("cache_write_5m_tokens"),
    cacheWrite1hTokens: tokens("cache_write_1h_tokens"),
    /** The price list used; null exactly when the cost is. */
    priceVersion: varchar("price_version", { length: 40 }),
    /** Exact; null means unpriced, never free. */
    costUsd: numeric("cost_usd", { precision: 24, scale: 12 }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("model_usage_called_at_idx").on(t.calledAt)],
);

export type ModelUsageRow = typeof modelUsage.$inferSelect;
export type NewModelUsageRow = typeof modelUsage.$inferInsert;
