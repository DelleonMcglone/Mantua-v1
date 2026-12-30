/**
 * The session as the shared loop reads it back. What the user wrote is theirs
 * and goes on whole. An answer goes on only when this loop wrote it and every
 * source its model was given is still cleared; one from the earlier loop was
 * written with everything in view, so a fixed line stands in for it.
 */
import { desc, eq } from "drizzle-orm";
import { db } from "../../db/client.ts";
import { chatMessages } from "../../db/schema/index.ts";
import type { NeutralMessage } from "../agent-infra/provider.ts";
import { isAuthorized } from "../data-sources/rights-registry.ts";
import { WITHHELD_TEXT } from "../inference-gate/gate.ts";
import type { StoredStep } from "./inputs.ts";

const HISTORY_LIMIT = 20;

/** What an assistant message of this loop is stored with. */
export interface StoredTurn {
  loop: "shared";
  /** The sources of every result the model was given whole. */
  given: readonly string[];
  steps: readonly { tool: string; args: unknown; ok: boolean; data?: unknown; error?: string }[];
}

export interface StoredMessage {
  role: string;
  content: string;
  parsedIntent: unknown;
}

const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const mayGoOn = (parsed: unknown): boolean => {
  const { loop, given } = record(parsed);
  return (
    loop === "shared" &&
    Array.isArray(given) &&
    given.every((s) => typeof s === "string" && isAuthorized(s, "external_inference", "anthropic"))
  );
};

export interface Session {
  /** The sources the answers that go on were written from: a new answer may repeat them. */
  given: string[];
  history: NeutralMessage[];
  /** Everything the user typed in the turns above. */
  typed: string[];
  /** The calls of the turns above that ended with a result, oldest first. */
  steps: StoredStep[];
}

/** @param rows a session's messages, oldest first */
export function readBack(rows: readonly StoredMessage[]): Session {
  const recent = rows
    .slice(-HISTORY_LIMIT)
    .filter((r) => (r.role === "user" || r.role === "assistant") && r.content.trim() !== "");
  return {
    given: [
      ...new Set(
        recent
          .filter((r) => r.role === "assistant" && mayGoOn(r.parsedIntent))
          .flatMap((r) => record(r.parsedIntent)["given"] as string[]),
      ),
    ],
    history: recent.map((r) => ({
      role: r.role as "user" | "assistant",
      content: r.role === "user" || mayGoOn(r.parsedIntent) ? r.content : WITHHELD_TEXT,
    })),
    typed: recent.filter((r) => r.role === "user").map((r) => r.content),
    steps: rows.flatMap((r) => {
      const { loop, steps } = record(r.parsedIntent);
      return (Array.isArray(steps) ? (steps as unknown[]) : []).flatMap((s) => {
        const { tool, args, ok, data } = record(s);
        // The earlier loop's arguments hold ids of the source: only its result is read.
        return ok === true && typeof tool === "string"
          ? [{ tool, args: loop === "shared" ? record(args) : {}, data: record(data) }]
          : [];
      });
    }),
  };
}

/** Far more than is told: a preview of some turns ago can still be confirmed. */
const ROWS_READ = 60;

export const loadSession = async (sessionId: string): Promise<Session> => {
  const newestFirst = await db
    .select({
      role: chatMessages.role,
      content: chatMessages.content,
      parsedIntent: chatMessages.parsedIntent,
    })
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, sessionId))
    .orderBy(desc(chatMessages.createdAt))
    .limit(ROWS_READ);
  return readBack(newestFirst.reverse());
};
