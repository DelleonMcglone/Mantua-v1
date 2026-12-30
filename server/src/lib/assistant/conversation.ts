/**
 * Task 032 — a conversation, persisted so it resumes across sessions and
 * devices: each turn reads the earlier turns (as text) and the session
 * focus (the game or slate being discussed) from the store, answers, and
 * is recorded insert-only with its sources, checks, focus, model and
 * prompt version. Preferences (the default paper account) come from the
 * versioned settings, never from chat.
 */

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { assistantConversations, assistantTurns } from "../../db/schema/assistant.ts";
import { paperAccountsOf } from "../paper-trading/accounts.ts";
import type { ModelClient } from "../research/agent/runtime.ts";
import { ASSISTANT_MODEL, ASSISTANT_PROMPT_VERSION } from "./prompt.ts";
import type { ToolContext } from "./registry.ts";
import { converse, type Answer, type Focus } from "./runtime.ts";
import { offeredTools } from "./tools.ts";
import { plain } from "./tools-util.ts";

interface Settings {
  defaultPaperAccountId: string | null;
  historyTurns: number;
}
const FILE = new URL("../../../../docs/assistant/settings.json", import.meta.url);

/** @returns the assistant settings in force at t */
export function assistantSettingsAt(t: number): Settings {
  const doc = JSON.parse(readFileSync(FILE, "utf8")) as {
    versions: { validFrom: string; settings: Settings }[];
  };
  const v = doc.versions.filter((x) => Date.parse(x.validFrom) <= t).at(-1);
  if (!v) throw new Error("no assistant settings in force");
  return v.settings;
}

/** @returns the paper account previews are made on: the settings' one, else the first that is not archived */
export async function defaultAccount(db: DB, s: Settings): Promise<string> {
  if (s.defaultPaperAccountId) return s.defaultPaperAccountId;
  const open = (await paperAccountsOf(db, "live_paper")).find((a) => a.replacedBy === null);
  if (!open) throw new Error("no paper account is open: create one before asking for previews");
  return open.account.id;
}

export interface ChatResult extends Answer {
  conversationId: string;
}

/** A loop that answers in place of the existing one (the agent switch, `operator-turn.ts`). */
export type ChatLoop = (turn: {
  message: string;
  /** Every earlier turn of the conversation, oldest first. */
  turns: readonly {
    message: string;
    answer: string;
    sources: unknown;
    mode: string;
    checks: unknown;
  }[];
  /** How many of the latest turns the model is told. */
  historyTurns: number;
  focus: Focus;
  ctx: ToolContext;
}) => Promise<Answer>;

/**
 * @param db the Drizzle client
 * @param client the model client
 * @param conversationId an existing conversation to continue, or null for a new one
 * @param message the user's message
 * @param now unix ms
 * @param loop absent: the existing loop answers
 */
export async function chat(
  db: DB,
  client: ModelClient,
  conversationId: string | null,
  message: string,
  now: number,
  loop?: ChatLoop,
): Promise<ChatResult> {
  const s = assistantSettingsAt(now);
  let id = conversationId;
  const known = id
    ? await db.select().from(assistantConversations).where(eq(assistantConversations.id, id))
    : [];
  if (!id || known.length === 0) {
    id = `AC-${randomUUID()}`;
    await db.insert(assistantConversations).values({
      id,
      createdAt: new Date(now),
      model: ASSISTANT_MODEL,
      promptVersion: ASSISTANT_PROMPT_VERSION,
    });
  }
  const turns = await db
    .select()
    .from(assistantTurns)
    .where(eq(assistantTurns.conversationId, id))
    .orderBy(asc(assistantTurns.id));
  const recent = turns.slice(-s.historyTurns);
  const history = recent.flatMap((t) => [
    { role: "user" as const, text: t.message },
    { role: "assistant" as const, text: t.answer },
  ]);
  const focus = (recent.at(-1)?.focus as Focus | undefined) ?? { gameIds: [], note: null };
  const accountId = await defaultAccount(db, s).catch(() => "none");
  const ctx = { db, now, accountId, conversationId: id };
  const a = loop
    ? await loop({ message, turns, historyTurns: s.historyTurns, focus, ctx })
    : await converse(message, history, focus, client, offeredTools(), ctx);
  await db.insert(assistantTurns).values({
    conversationId: id,
    at: new Date(now),
    message,
    answer: a.text,
    mode: a.mode,
    sources: plain(a.sources),
    checks: a.checks,
    focus: a.focus,
    model: a.model,
    promptVersion: a.promptVersion,
  });
  return { ...a, conversationId: id };
}
