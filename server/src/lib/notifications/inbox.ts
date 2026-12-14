/**
 * The in-app notification inbox (owner, 2026-12-13), pure.
 *
 * Every message the dispatcher handles (lib/push/dispatch.ts) is stored
 * here first, whether or not the user has browser push: the inbox is the
 * record, push is one way of delivering it. Messages are built from
 * recorded events (the activity spine, the live-sync passes, the event
 * monitor), so a notification reports what happened, never what an agent
 * said it would do.
 */
import type { PushMessage } from "../push/notifications.ts";
import { agentDetailOf, type AgentDetail } from "./agent-detail.ts";
import type { PushTopic } from "../push/topics.ts";

export const INBOX_TOPICS = [
  "trades",
  "positions",
  "games",
  "agent",
  "settlement",
  "system",
  "summary",
  "approval",
  "market",
] as const;
export type InboxTopic = (typeof INBOX_TOPICS)[number];
export type InboxMode = "live" | "paper";
export type InboxTone = "info" | "success" | "warning" | "error";

export interface InboxItem {
  /** Unique per user: the second write of one tag is dropped. */
  tag: string;
  topic: InboxTopic;
  mode: InboxMode;
  tone: InboxTone;
  title: string;
  body: string;
  url: string;
  data?: Record<string, unknown>;
}

/** The categories a user can switch off for the inbox (failures are always kept). */
export const INBOX_PREF_TOPICS = [
  "trades",
  "agent",
  "positions",
  "games",
  "settlement",
  "summary",
  "approval",
  "market",
] as const;
export type InboxPrefTopic = (typeof INBOX_PREF_TOPICS)[number];
export type InboxPrefs = Record<InboxPrefTopic, boolean>;

/**
 * @param stored the user's saved switches, as stored (missing means on)
 * @returns every category with its switch
 */
export function inboxPrefs(stored: unknown): InboxPrefs {
  const s =
    typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
  const out = {} as InboxPrefs;
  for (const t of INBOX_PREF_TOPICS) out[t] = s[t] !== false;
  return out;
}

/**
 * @param stored the user's saved switches
 * @param item a notification about to be stored
 * @returns whether to keep it; an error is kept whatever the switches say
 */
export function inboxWanted(stored: unknown, item: Pick<InboxItem, "topic" | "tone">): boolean {
  if (item.tone === "error") return true;
  const prefs = inboxPrefs(stored);
  return (INBOX_PREF_TOPICS as readonly string[]).includes(item.topic)
    ? prefs[item.topic as InboxPrefTopic]
    : true;
}

export interface InboxStore {
  /** True when the row was new; false when this (user, tag) already exists. */
  insert(userId: string, item: InboxItem): Promise<boolean>;
}

const TONE: Record<PushTopic, InboxTone> = {
  trades: "success",
  agent: "info",
  settlement: "info",
  positions: "warning",
  games: "info",
};

/**
 * @param message a message the dispatcher is about to deliver
 * @returns the inbox row for it, or null for a message that is not kept (the push test)
 */
export function inboxItemFor(message: PushMessage, mode: InboxMode = "live"): InboxItem | null {
  if (message.tag.startsWith("test:")) return null;
  return {
    tag: message.tag,
    topic: message.topic,
    mode,
    tone: /^You won\b/.test(message.title) ? "success" : TONE[message.topic],
    title: message.title,
    body: message.body,
    url: message.url,
  };
}

/** A recorded action that did not go through, as the activity spine holds it. */
export interface FailedAction {
  id: string;
  kind: string;
  actor: string;
  summary: string;
  txHash: string | null;
  refId: string | null;
}

const TRADE_KINDS = new Set(["market_buy", "market_sell", "combo_open", "combo_close", "hedge"]);

/**
 * @param row an activity entry recorded as failed
 * @returns the failure alert for it, or null when the entry is not a trade or an agent action
 */
export function failureItemFor(row: FailedAction): InboxItem | null {
  const byAgent = row.actor === "agent";
  if (!TRADE_KINDS.has(row.kind) && !byAgent) return null;
  return {
    tag: `failed:${row.txHash ?? row.refId ?? row.id}:${row.kind}`,
    topic: byAgent ? "agent" : "trades",
    mode: "live",
    tone: "error",
    title: byAgent ? "Your agent's action did not go through" : "Trade did not go through",
    body: `${row.summary}. Nothing was charged for it.`.replace(/\.\.\s/, ". "),
    url: byAgent ? "/?open=agent" : "/?open=profile",
  };
}

export interface InboxView {
  id: string;
  topic: string;
  mode: string;
  tone: string;
  title: string;
  body: string;
  url: string;
  createdAt: string;
  read: boolean;
  /** The agent's record of the action, when the row is an agent action. */
  detail: AgentDetail | null;
}

/** The row as the API returns it: no user id, no tag, and only the agent record from its data. */
export function inboxView(row: {
  id: string;
  topic: string;
  mode: string;
  tone: string;
  title: string;
  body: string;
  url: string;
  createdAt: Date;
  readAt: Date | null;
  data?: unknown;
}): InboxView {
  return {
    id: row.id,
    topic: row.topic,
    mode: row.mode,
    tone: row.tone,
    title: row.title,
    body: row.body,
    url: row.url,
    createdAt: row.createdAt.toISOString(),
    read: row.readAt !== null,
    detail: agentDetailOf(row.data),
  };
}
